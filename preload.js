// Minimal, fixed bridge between the app's pages and the main process. API keys never cross it toward the page.
const { contextBridge, ipcRenderer } = require("electron");

const CHANNELS = new Set(["store:load", "store:save", "search:status", "search:run", "llm:complete", "downloads:save", "settings:get", "settings:set", "settings:test", "app:open-settings", "openrouter:signin", "openrouter:cancel", "app:get-fixes"]);

contextBridge.exposeInMainWorld("fsd", {
  aiName: ipcRenderer.sendSync("app:ai-name"),
  invoke: (channel, arg) => {
    if (!CHANNELS.has(channel)) return Promise.reject(new Error("[not_granted] Unknown channel"));
    return ipcRenderer.invoke(channel, arg);
  },
});
