Config = {}

local function readSetting(name, fallback)
    if type(get) ~= "function" then
        return fallback
    end
    local value = get(name)
    if value == nil or value == false or value == "" then
        return fallback
    end
    return value
end

local function readBoolSetting(name, fallback)
    if type(get) ~= "function" then
        return fallback
    end
    local value = get(name)
    if type(value) == "string" then
        if value == "true" then
            return true
        end
        if value == "false" then
            return false
        end
    elseif value == true then
        return true
    end
    return fallback
end

local function loadLocalSecrets()
    if type(fileExists) ~= "function" or not fileExists("server/secrets.json") then
        return {}
    end
    local handle = fileOpen("server/secrets.json", true)
    if not handle then
        return {}
    end
    local size = fileGetSize(handle)
    local raw = size > 0 and fileRead(handle, size) or ""
    fileClose(handle)

    if type(raw) ~= "string" or raw == "" or type(fromJSON) ~= "function" then
        return {}
    end

    local parsed = fromJSON(raw)
    if type(parsed) ~= "table" then
        return {}
    end
    if type(parsed[1]) == "table" and not parsed.apiSecret and not parsed.apiKey then
        parsed = parsed[1]
    end
    return parsed
end

local localSecrets = loadLocalSecrets()

local function readConfigValue(settingName, secretKey, fallback)
    local fromSetting = readSetting(settingName, nil)
    if fromSetting ~= nil then
        return fromSetting
    end
    local fromFile = localSecrets[secretKey]
    if fromFile ~= nil and fromFile ~= false and fromFile ~= "" then
        return fromFile
    end
    return fallback
end

Config.API = {
    url = tostring(readConfigValue("apiUrl", "apiUrl", "http://127.0.0.1:3000/api/mta")),
    key = tostring(readConfigValue("apiKey", "apiKey", "mta-server-key-1")),
    secret = tostring(readConfigValue("apiSecret", "apiSecret", "your-super-secret-hmac-key-change-this-in-production")),
    timeoutMs = 7000,
}

Config.Queue = {
    batchSize = 15,
    flushIntervalMs = 5000,
    maxBufferSize = 500,
}

Config.Intervals = {
    heartbeatMs = 60000,
    positionTrackMs = 30000,
    statusSyncMs = 60000,
    damageAggregateMs = 1500,
}

Config.CircuitBreaker = {
    maxConsecutiveFailures = 5,
    cooldownMs = 30000,
    maxCooldownMs = 300000,
}

Config.ElementDataKeys = {
    charId = "char:id",
    money = "char:money",
    bank = "char:bankmoney",
    dirtyMoney = "char:moneysujo",
    level = "Sys:Level",
    xp = "LSys:EXP",
    job = "job",
    playedTime = "char:playedTime",
    thirst = "char:thirst",
    hunger = "char:hunger",
    premiumPoints = "char:pp",
    faction = "char:dutyfaction",
}

Config.Collectors = {
    PLAYER_JOIN = true,
    PLAYER_QUIT = true,
    PLAYER_SPAWN = true,
    PLAYER_WASTED = true,
    PLAYER_DAMAGE = true,
    PLAYER_CHAT = true,
    VEHICLE_ENTER = true,
    VEHICLE_EXIT = true,
    PLAYER_STATUS_SYNC = true,
    PLAYER_POSITION = true,
}

Config.Debug = readBoolSetting("debug", false)

if tostring(Config.API.secret):find("change-this", 1, true) then
    outputDebugString(
        "[mta_analytics_resource] AVISO: usando MTA_SECRET padrão. Configure apiSecret em server/secrets.json ou settings.xml.",
        2
    )
end
