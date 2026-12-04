import 'dart:js_interop';

import '../../domain/models/booth_models.dart';

@JS('PavilionWebMqtt')
external _PavilionWebMqttJs? get _bridge;

extension type _PavilionWebMqttJs._(JSObject _) implements JSObject {
  external void connect(
    String brokerUrl,
    String topic,
    String roomLabel,
    JSFunction onStatus,
  );
  external bool publish(String topic, String payload, bool qos1);
  external void disconnect();
}

bool get isAvailable => _bridge != null;

Future<void> connect({
  required MqttConfig config,
  required void Function(MqttLinkStatus status, String message) onStatus,
}) async {
  final api = _bridge;
  if (api == null) return;
  final wsPort = config.transport == MqttTransport.wss ? config.port : 8084;
  final wsUrl = 'wss://${config.host}:$wsPort${config.wsPath}';

  api.connect(
    wsUrl,
    config.topic,
    config.cleanRoomId,
    ((JSString stateJs, JSString msgJs) {
      final state = stateJs.toDart;
      final msg = msgJs.toDart;
      switch (state) {
        case 'connected':
          onStatus(MqttLinkStatus.connected, msg);
          break;
        case 'connecting':
          onStatus(MqttLinkStatus.connecting, msg);
          break;
        case 'error':
          onStatus(MqttLinkStatus.error, msg);
          break;
        default:
          onStatus(MqttLinkStatus.disconnected, msg);
      }
    }).toJS,
  );
}

bool publish({
  required String topic,
  required String payload,
  required bool qos1,
}) {
  final api = _bridge;
  if (api == null) return false;
  return api.publish(topic, payload, qos1);
}

void disconnect() {
  _bridge?.disconnect();
}
