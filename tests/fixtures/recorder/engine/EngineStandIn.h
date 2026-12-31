// What of the engine RecorderHook.cpp uses, as little as makes it run without one
// (hook-driver.cpp). The headers beside this one have the engine's paths and include it.
#pragma once

#include <algorithm>
#include <map>
#include <string>
#include <vector>

class CEventClient {
public:
	CEventClient(const std::string&, int, bool) {}
	virtual ~CEventClient();
	virtual bool WantsEvent(const std::string&) { return false; }
	virtual void Update() {}
	virtual void GameFramePost(int) {}
	virtual void TeamDied(int) {}
	virtual void GameOver(const std::vector<unsigned char>&) {}
};

struct EventHandler {
	std::vector<CEventClient*> clients;

	void AddClient(CEventClient* client) { clients.push_back(client); }

	template<typename Event>
	void Send(const std::string& name, Event event)
	{
		for (CEventClient* client: clients)
			if (client->WantsEvent(name))
				event(*client);
	}
};
inline EventHandler eventHandler;

inline CEventClient::~CEventClient() { std::erase(eventHandler.clients, this); }

struct GlobalUnsynced {
	bool globalQuit = false;
	bool globalReload = false;
};
inline GlobalUnsynced unsynced;
inline GlobalUnsynced* gu = &unsynced;

struct GuiHandler {
	void RunCustomCommands(const std::vector<std::string>&, bool) {}
};
inline GuiHandler* guihandler = nullptr;

struct ConfigHandler {
	std::map<std::string, std::string> strings;

	std::string GetString(const std::string& name) { return strings[name]; }
	bool GetBool(const std::string&) { return false; }
	float GetFloat(const std::string&) { return 0.0f; }
	int GetInt(const std::string&) { return 0; }
};
inline ConfigHandler config;
inline ConfigHandler* configHandler = &config;

struct ConfigOption {
	template<typename Value> ConfigOption& defaultValue(Value) { return *this; }
	ConfigOption& description(const char*) { return *this; }
};
#define CONFIG(type, name) static ConfigOption option_##name = ConfigOption()
inline void IgnoreLog(...) {}
#define LOG(...) IgnoreLog(__VA_ARGS__)
#define LOG_L(level, ...) IgnoreLog(__VA_ARGS__)
