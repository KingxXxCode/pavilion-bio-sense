import '../../domain/models/booth_models.dart';

import 'mqtt_web_bridge_stub.dart'
    if (dart.library.js_interop) 'mqtt_web_bridge_web.dart' as impl;

bool get isRealtimeBridgeAvailable => impl.isAvailable;

Future<void> realtimeConnect({
  required MqttConfig config,
  required void Function(MqttLinkStatus status, String message) onStatus,
}) {
  return impl.connect(config: config, onStatus: onStatus);
}

bool realtimePublish({
  required String payload,
  required bool important,
  required bool isHeartbeat,
}) {
  return impl.publish(
    payload: payload,
    important: important,
    isHeartbeat: isHeartbeat,
  );
}

void realtimeDisconnect() {
  impl.disconnect();
}
