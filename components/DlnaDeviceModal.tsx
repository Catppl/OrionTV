import React, { useEffect } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Cast, RefreshCw, X } from "lucide-react-native";
import { useCastStore } from "@/stores/castStore";

interface DlnaDeviceModalProps {
  uri?: string;
  title?: string;
  poster?: string;
}

export const DlnaDeviceModal: React.FC<DlnaDeviceModalProps> = ({ uri, title, poster }) => {
  const {
    isModalVisible,
    isSupported,
    isDiscovering,
    devices,
    connectedDevice,
    castState,
    error,
    closeModal,
    startDiscovery,
    stopDiscovery,
    castMedia,
    disconnect,
    clearError,
  } = useCastStore();

  useEffect(() => {
    if (isModalVisible && isSupported && !connectedDevice) {
      startDiscovery();
    }
    return () => {
      if (isModalVisible && !connectedDevice) stopDiscovery();
    };
  }, [isModalVisible, isSupported, connectedDevice, startDiscovery, stopDiscovery]);

  const onSelectDevice = async (device: (typeof devices)[number]) => {
    if (!uri || !title) return;
    try {
      await castMedia(device, { uri, title, poster });
      closeModal();
    } catch {
      // Error is exposed by the store and shown in the modal.
    }
  };

  return (
    <Modal visible={isModalVisible} transparent animationType="fade" onRequestClose={closeModal}>
      <View style={styles.backdrop}>
        <View style={styles.modal}>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Cast color="#fff" size={22} />
              <Text style={styles.title}>选择投屏设备</Text>
            </View>
            <Pressable onPress={closeModal} accessibilityLabel="关闭投屏设备窗口">
              <X color="#fff" size={22} />
            </Pressable>
          </View>

          {!isSupported ? (
            <Text style={styles.message}>当前版本仅支持 Android DLNA 投屏。</Text>
          ) : connectedDevice ? (
            <View>
              <Text style={styles.connected}>已连接：{connectedDevice.name}</Text>
              <Text style={styles.state}>状态：{castState}</Text>
              <Pressable style={styles.disconnectButton} onPress={disconnect}>
                <Text style={styles.buttonText}>断开投屏</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <View style={styles.searchRow}>
                <Text style={styles.message}>{isDiscovering ? "正在搜索局域网电视…" : "请选择电视"}</Text>
                <Pressable onPress={startDiscovery} accessibilityLabel="重新搜索 DLNA 电视">
                  {isDiscovering ? <ActivityIndicator color="#20e070" /> : <RefreshCw color="#20e070" size={20} />}
                </Pressable>
              </View>
              <FlatList
                data={devices}
                keyExtractor={(item) => item.id}
                contentContainerStyle={styles.list}
                ListEmptyComponent={!isDiscovering ? <Text style={styles.empty}>未发现 DLNA 电视，请确认手机和电视在同一 Wi-Fi。</Text> : null}
                renderItem={({ item }) => (
                  <Pressable style={styles.deviceItem} onPress={() => onSelectDevice(item)}>
                    <Cast color="#20e070" size={24} />
                    <View style={styles.deviceText}>
                      <Text style={styles.deviceName}>{item.name}</Text>
                      {item.model ? <Text style={styles.deviceModel}>{item.model}</Text> : null}
                    </View>
                  </Pressable>
                )}
              />
            </>
          )}

          {error ? (
            <Pressable onPress={clearError}>
              <Text style={styles.error}>{error}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.65)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modal: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "80%",
    backgroundColor: "#171717",
    borderRadius: 14,
    padding: 20,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: { color: "#fff", fontSize: 18, fontWeight: "700" },
  message: { color: "#ddd", fontSize: 15, flex: 1 },
  searchRow: { flexDirection: "row", alignItems: "center", marginBottom: 12 },
  list: { gap: 8 },
  deviceItem: {
    minHeight: 58,
    borderRadius: 10,
    backgroundColor: "#262626",
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  deviceText: { flex: 1 },
  deviceName: { color: "#fff", fontSize: 16, fontWeight: "600" },
  deviceModel: { color: "#999", fontSize: 12, marginTop: 3 },
  empty: { color: "#999", textAlign: "center", paddingVertical: 24, lineHeight: 21 },
  connected: { color: "#20e070", fontSize: 16, fontWeight: "600", marginBottom: 10 },
  state: { color: "#ccc", marginBottom: 16 },
  disconnectButton: { backgroundColor: "#343434", borderRadius: 8, padding: 12, alignItems: "center" },
  buttonText: { color: "#fff", fontWeight: "600" },
  error: { color: "#ff7777", marginTop: 14, lineHeight: 20 },
});
