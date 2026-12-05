import 'dart:convert';

import '../../domain/models/booth_models.dart';
import 'mqtt_web_bridge.dart';

/// Zero-MQTT Realtime Telemetry Publisher.
///  - On Flutter Web: streams over Direct WebRTC P2P DataChannel (port 443) +
///    HTTPS-443 Cloud Relay (ntfy.sh) + Same-Origin BroadcastChannel.
///  - On Android/iOS/Desktop: posts directly over standard HTTPS Port 443.
class MqttPublisherService {
  MqttConfig _config = const MqttConfig();

  MqttLinkStatus _status = MqttLinkStatus.disconnected;
  MqttLinkStatus get status => _status;

  String _statusMessage = 'Linking...';
  String get statusMessage => _statusMessage;

  MqttConfig get config => _config;

  void Function(MqttLinkStatus status, String message)? onStatusChanged;

  Future<void> connect(MqttConfig config) async {
    disconnect();
    _config = config;
    _emitStatus(MqttLinkStatus.connecting, 'Linking · ${config.cleanRoomId}...');

    if (isRealtimeBridgeAvailable) {
      await realtimeConnect(
        config: config,
        onStatus: (status, msg) => _emitStatus(status, msg),
      );
      return;
    }

    _emitStatus(MqttLinkStatus.error, 'Realtime bridge unavailable');
  }

  bool publishTelemetry({
    required List<BoothSubject> subjects,
    required List<BoothPresenter> presenters,
    required ControlMode mode,
    String? cameraPreset,
    String? screenMode,
    bool? videoMuted,
    bool reliable = false,
    bool isHeartbeat = false,
  }) {
    final payloadMap = <String, dynamic>{
      'version': 3,
      'timestamp': DateTime.now().millisecondsSinceEpoch,
      'mode': mode == ControlMode.camera ? 'camera' : 'manual',
      'booth': {'widthMeters': 8.8, 'depthMeters': 6.4},
      'count': subjects.length,
      'people': subjects.map((s) => s.toJson()).toList(),
      'presenters': presenters.map((p) => p.toJson()).toList(),
    };

    if (cameraPreset != null && cameraPreset.isNotEmpty) {
      payloadMap['cameraPreset'] = cameraPreset;
    }
    if (screenMode != null && screenMode.isNotEmpty) {
      payloadMap['screenMode'] = screenMode;
    }
    if (videoMuted != null) {
      payloadMap['videoMuted'] = videoMuted;
    }

    final encoded = jsonEncode(payloadMap);
    return realtimePublish(
      payload: encoded,
      important: reliable,
      isHeartbeat: isHeartbeat,
    );
  }

  void disconnect() {
    realtimeDisconnect();
  }

  void _emitStatus(MqttLinkStatus status, String message) {
    _status = status;
    _statusMessage = message;
    onStatusChanged?.call(status, message);
  }
}
