import { create } from "zustand";
import {
  addListener,
  connect,
  disconnect,
  dlnaEvents,
  getDlnaMimeType,
  getPositionInfo,
  isDlnaSupported,
  pause,
  play,
  seek,
  setMedia,
  startDiscovery,
  stop,
  stopDiscovery,
  type DlnaDevice,
} from "@/services/dlna";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("CastStore");

type CastState = "idle" | "searching" | "connecting" | "playing" | "paused" | "stopped" | "error";

interface CastMedia {
  uri: string;
  title: string;
  poster?: string;
}

interface CastStoreState {
  isSupported: boolean;
  isModalVisible: boolean;
  isDiscovering: boolean;
  devices: DlnaDevice[];
  connectedDevice: DlnaDevice | null;
  castState: CastState;
  currentMedia: CastMedia | null;
  positionMs: number;
  durationMs: number;
  lastPositionMs: number;
  error: string | null;
  openModal: () => void;
  closeModal: () => void;
  startDiscovery: () => Promise<void>;
  stopDiscovery: () => Promise<void>;
  castMedia: (device: DlnaDevice, media: CastMedia) => Promise<void>;
  play: () => Promise<void>;
  pause: () => Promise<void>;
  stop: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  disconnect: () => Promise<void>;
  clearError: () => void;
}

let positionTimer: ReturnType<typeof setInterval> | null = null;
let listenersInstalled = false;

const stopPositionPolling = () => {
  if (positionTimer) {
    clearInterval(positionTimer);
    positionTimer = null;
  }
};

const startPositionPolling = () => {
  stopPositionPolling();
  positionTimer = setInterval(async () => {
    try {
      const position = await getPositionInfo();
      useCastStore.setState({
        positionMs: position.positionMs,
        durationMs: position.durationMs,
        lastPositionMs: position.positionMs,
      });
    } catch (error) {
      logger.debug("DLNA position polling failed", error);
    }
  }, 3000);
};

const installNativeListeners = () => {
  if (listenersInstalled || !isDlnaSupported) return;
  listenersInstalled = true;

  addListener(dlnaEvents.deviceFound, (device: DlnaDevice) => {
    useCastStore.setState((state) => ({
      devices: state.devices.some((item) => item.id === device.id)
        ? state.devices.map((item) => (item.id === device.id ? device : item))
        : [...state.devices, device],
    }));
  });

  addListener(dlnaEvents.discoveryState, (event: { state?: string }) => {
    useCastStore.setState({ isDiscovering: event.state === "searching" });
  });

  addListener(dlnaEvents.castState, (event: { state?: CastState }) => {
    if (event.state && ["playing", "paused", "stopped"].includes(event.state)) {
      useCastStore.setState({ castState: event.state });
    }
  });

  addListener(dlnaEvents.error, (event: { message?: string }) => {
    useCastStore.setState({
      castState: "error",
      error: event.message || "DLNA 投屏失败",
    });
  });
};

export const useCastStore = create<CastStoreState>((set, get) => ({
  isSupported: isDlnaSupported,
  isModalVisible: false,
  isDiscovering: false,
  devices: [],
  connectedDevice: null,
  castState: "idle",
  currentMedia: null,
  positionMs: 0,
  durationMs: 0,
  lastPositionMs: 0,
  error: null,

  openModal: () => {
    installNativeListeners();
    set({ isModalVisible: true, error: null });
  },

  closeModal: () => set({ isModalVisible: false }),

  startDiscovery: async () => {
    installNativeListeners();
    set({ devices: [], isDiscovering: true, castState: "searching", error: null });
    try {
      await startDiscovery();
    } catch (error) {
      const message = error instanceof Error ? error.message : "无法搜索 DLNA 电视";
      set({ isDiscovering: false, castState: "error", error: message });
    }
  },

  stopDiscovery: async () => {
    try {
      await stopDiscovery();
    } finally {
      set({ isDiscovering: false });
    }
  },

  castMedia: async (device, media) => {
    set({ connectedDevice: device, castState: "connecting", error: null });
    try {
      await connect(device.id);
      await setMedia({
        uri: media.uri,
        title: media.title,
        poster: media.poster,
        mimeType: getDlnaMimeType(media.uri),
      });
      await play();
      set({ connectedDevice: device, currentMedia: media, castState: "playing", lastPositionMs: 0 });
      startPositionPolling();
    } catch (error) {
      const message = error instanceof Error ? error.message : "电视无法播放此地址";
      set({ connectedDevice: null, castState: "error", error: message });
      throw error;
    }
  },

  play: async () => {
    await play();
    set({ castState: "playing" });
  },

  pause: async () => {
    await pause();
    set({ castState: "paused" });
  },

  stop: async () => {
    await stop();
    set({ castState: "stopped" });
  },

  seek: async (positionMs) => {
    await seek(positionMs);
    set({ positionMs, lastPositionMs: positionMs });
  },

  disconnect: async () => {
    try {
      const position = await getPositionInfo();
      set({ lastPositionMs: position.positionMs });
    } catch (error) {
      logger.debug("Unable to read final DLNA position", error);
    }
    stopPositionPolling();
    try {
      await stop();
    } catch (error) {
      logger.debug("DLNA stop failed while disconnecting", error);
    }
    await disconnect();
    set({ connectedDevice: null, castState: "idle", currentMedia: null });
  },

  clearError: () => set({ error: null, castState: "idle" }),
}));
