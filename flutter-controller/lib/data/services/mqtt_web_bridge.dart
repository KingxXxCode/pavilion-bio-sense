import '../../domain/models/booth_models.dart';

import 'mqtt_web_bridge_stub.dart'
    if (dart.library.js_interop) 'mqtt_web_bridge_web.dart' as impl;

bool get isWebMqttBridgeAvailable => impl.isAvailable;

Future<void> webMqttConnect({
  required MqttConfig config,
  required void Function(MqttLinkStatus status, String message) onStatus,
}) {
  return impl.connect(config: config, onStatus: onStatus);
}

bool webMqttPublish({
  required String topic,
  required String payload,
  required bool qos1,
}) {
  return impl.publish(topic: topic, payload: payload, qos1: qos1);
}

void webMqttDisconnect() {
  impl.disconnect();
}
