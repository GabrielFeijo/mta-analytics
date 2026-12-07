MtaAnalyticsQueue = {}
MtaAnalyticsQueue.events = {}
MtaAnalyticsQueue.timer = nil
MtaAnalyticsQueue.totalQueued = 0
MtaAnalyticsQueue.totalDropped = 0

local MAX_BACKEND_BATCH_SIZE = 200
local MAX_FORCE_FLUSH_BATCHES = 3
local SPOOL_FILE_PATH = "server/pending-spool.json"

local function trimBufferIfNeeded()
    local maxSize = Config.Queue.maxBufferSize or 500
    local total = #MtaAnalyticsQueue.events
    if total <= maxSize then
        return
    end

    local overflow = total - maxSize
    local kept = {}
    for i = overflow + 1, total do
        kept[#kept + 1] = MtaAnalyticsQueue.events[i]
    end
    MtaAnalyticsQueue.events = kept
    MtaAnalyticsQueue.totalDropped = MtaAnalyticsQueue.totalDropped + overflow
end

function MtaAnalyticsQueue.recordDropped(count)
    local amount = tonumber(count) or 0
    if amount > 0 then
        MtaAnalyticsQueue.totalDropped = MtaAnalyticsQueue.totalDropped + amount
    end
end

function MtaAnalyticsQueue.add(event)
    if type(event) ~= "table" or not event.eventType then
        return false
    end

    MtaAnalyticsQueue.events[#MtaAnalyticsQueue.events + 1] = event
    MtaAnalyticsQueue.totalQueued = MtaAnalyticsQueue.totalQueued + 1
    trimBufferIfNeeded()

    MtaAnalyticsUtils.debugLog(
        "Evento enfileirado: " .. tostring(event.eventType) .. " (" .. tostring(#MtaAnalyticsQueue.events) .. " na fila)"
    )

    if #MtaAnalyticsQueue.events >= (Config.Queue.batchSize or 15) then
        MtaAnalyticsQueue.flush(false)
    end
    return true
end

function MtaAnalyticsQueue.requeueBatch(failedEvents)
    if type(failedEvents) ~= "table" or #failedEvents == 0 then
        return
    end

    local merged = {}
    for i = 1, #failedEvents do
        merged[i] = failedEvents[i]
    end
    local existing = MtaAnalyticsQueue.events
    local offset = #merged
    for i = 1, #existing do
        merged[offset + i] = existing[i]
    end
    MtaAnalyticsQueue.events = merged
    trimBufferIfNeeded()
end

function MtaAnalyticsQueue.flush(forceFlush)
    if #MtaAnalyticsQueue.events == 0 then
        return false
    end

    local maxIterations = forceFlush and MAX_FORCE_FLUSH_BATCHES or 1
    local dispatched = false

    for _ = 1, maxIterations do
        local total = #MtaAnalyticsQueue.events
        if total == 0 then
            break
        end
        if MtaAnalyticsRequest and not MtaAnalyticsRequest.canDispatch(forceFlush) then
            break
        end

        local configuredMax = math.min((Config.Queue.batchSize or 15) * 4, MAX_BACKEND_BATCH_SIZE)
        local batchLimit = math.min(total, math.max(1, configuredMax))
        local batch = {}
        local remaining = {}

        for i = 1, batchLimit do
            batch[i] = MtaAnalyticsQueue.events[i]
        end
        for i = batchLimit + 1, total do
            remaining[#remaining + 1] = MtaAnalyticsQueue.events[i]
        end
        MtaAnalyticsQueue.events = remaining

        MtaAnalyticsRequest.sendBatch(batch, forceFlush)
        dispatched = true
    end

    return dispatched
end

function MtaAnalyticsQueue.startTimer()
    MtaAnalyticsQueue.stopTimer()
    MtaAnalyticsQueue.timer = setTimer(function()
        MtaAnalyticsQueue.flush(false)
    end, Config.Queue.flushIntervalMs or 5000, 0)
end

function MtaAnalyticsQueue.stopTimer()
    if MtaAnalyticsQueue.timer and isTimer(MtaAnalyticsQueue.timer) then
        killTimer(MtaAnalyticsQueue.timer)
    end
    MtaAnalyticsQueue.timer = nil
end

function MtaAnalyticsQueue.clearSpoolIfEmpty()
    if #MtaAnalyticsQueue.events == 0 and type(fileExists) == "function" and fileExists(SPOOL_FILE_PATH) then
        if type(fileDelete) == "function" then
            fileDelete(SPOOL_FILE_PATH)
        end
    end
end

function MtaAnalyticsQueue.persistSpool()
    if #MtaAnalyticsQueue.events == 0 then
        MtaAnalyticsQueue.clearSpoolIfEmpty()
        return false
    end
    if type(fileCreate) ~= "function" or type(fileWrite) ~= "function" or type(fileClose) ~= "function" then
        return false
    end

    local encoded = MtaAnalyticsUtils.encodeJsonObject({ events = MtaAnalyticsQueue.events })
    local handle = fileCreate(SPOOL_FILE_PATH)
    if not handle then
        return false
    end
    fileWrite(handle, encoded)
    fileClose(handle)
    return true
end

function MtaAnalyticsQueue.restoreSpool()
    if type(fileExists) ~= "function" or not fileExists(SPOOL_FILE_PATH) then
        return 0
    end
    if type(fileOpen) ~= "function" or type(fileGetSize) ~= "function" or type(fileRead) ~= "function" or type(fileClose) ~= "function" then
        return 0
    end

    local handle = fileOpen(SPOOL_FILE_PATH, true)
    if not handle then
        return 0
    end
    local size = fileGetSize(handle)
    local raw = size > 0 and fileRead(handle, size) or ""
    fileClose(handle)

    if type(fileDelete) == "function" then
        fileDelete(SPOOL_FILE_PATH)
    end

    if type(raw) ~= "string" or raw == "" or type(fromJSON) ~= "function" then
        return 0
    end

    local parsed = fromJSON(raw)
    if type(parsed) ~= "table" then
        return 0
    end
    if parsed.events == nil and type(parsed[1]) == "table" then
        parsed = parsed[1]
    end
    if type(parsed.events) ~= "table" then
        return 0
    end

    local validEvents = {}
    for i = 1, #parsed.events do
        local ev = parsed.events[i]
        if type(ev) == "table" and ev.eventType then
            validEvents[#validEvents + 1] = ev
        end
    end

    local restoredCount = #validEvents
    if restoredCount > 0 then
        local existing = MtaAnalyticsQueue.events
        for i = 1, #existing do
            validEvents[restoredCount + i] = existing[i]
        end
        MtaAnalyticsQueue.events = validEvents
        MtaAnalyticsQueue.totalQueued = MtaAnalyticsQueue.totalQueued + restoredCount
        trimBufferIfNeeded()
    end

    return restoredCount
end

function MtaAnalyticsQueue.getStatus()
    local reqStatus = MtaAnalyticsRequest and MtaAnalyticsRequest.getStatus and MtaAnalyticsRequest.getStatus() or {}
    return {
        pending = #MtaAnalyticsQueue.events,
        totalQueued = MtaAnalyticsQueue.totalQueued,
        totalDropped = MtaAnalyticsQueue.totalDropped,
        circuitOpen = MtaAnalyticsRequest and MtaAnalyticsRequest.isCircuitOpen() or false,
        circuitState = reqStatus.state or "CLOSED",
        inFlight = reqStatus.inFlight or 0,
    }
end
