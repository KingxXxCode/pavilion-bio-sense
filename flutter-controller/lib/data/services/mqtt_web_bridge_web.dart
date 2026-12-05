import 'dart:js_interop';

import '../../domain/models/booth_models.dart';

@JS('PavilionRealtime')
external _PavilionRealtimeJs? get _bridge;

extension type _PavilionRealtimeJs._(JSObject _) implements JSObject {
  external void connect(String roomId, JSFunction onStatus);
  external bool publish(String payload, bool important, bool isHeartbeat);
  external void disconnect();
}

bool get isAvailable => _bridge != null;

Future<void> connect({
  required MqttConfig config,
  required void Function(MqttLinkStatus status, String message) onStatus,
}) async {
  final api = _bridge;
  if (api == null) return;

  api.connect(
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
  required String payload,
  required bool important,
  required bool isHeartbeat,
}) {
  final api = _bridge;
  if (api == null) return false;
  return api.publish(payload, important, isHeartbeat);
}

void disconnect() {
  _bridge?.disconnect();
}
