import 'dart:convert';
import 'dart:math';

import 'package:mqtt_client/mqtt_client.dart';
import '../../domain/models/booth_models.dart';
import 'mqtt_client_factory.dart';

class MqttPublisherService {
  MqttClient? _client;
  MqttConfig _config = const MqttConfig();

  MqttLinkStatus _status = MqttLinkStatus.disconnected;
  MqttLinkStatus get status => _status;

  String _statusMessage = 'Not connected';
  String get statusMessage => _statusMessage;

  MqttConfig get config => _config;

  void Function(MqttLinkStatus status, String message)? onStatusChanged;

  Future<void> connect(MqttConfig config) async {
    disconnect();
    _config = config;
    _emitStatus(MqttLinkStatus.connecting, 'Connecting to ${config.host}...');

    final rand = Random();
    final suffix = List.generate(8, (_) => rand.nextInt(16).toRadixString(16)).join();
    final clientId = 'booth_ctrl_$suffix';

    final client = createPlatformMqttClient(config, clientId);
    client.logging(on: false);
    client.keepAlivePeriod = 25;
    client.autoReconnect = true;
    client.resubscribeOnAutoReconnect = false;
    client.connectTimeoutPeriod = 8000;

    client.onConnected = () {
      _emitStatus(MqttLinkStatus.connected, 'Connected · ${config.cleanRoomId}');
    };

    client.onDisconnected = () {
      if (_client == client) {
        _emitStatus(MqttLinkStatus.disconnected, 'Disconnected');
      }
    };

    client.onAutoReconnect = () {
      if (_client == client) {
        _emitStatus(MqttLinkStatus.connecting, 'Reconnecting...');
      }
    };

    client.onAutoReconnected = () {
      if (_client == client) {
        _emitStatus(MqttLinkStatus.connected, 'Connected · ${config.cleanRoomId}');
      }
    };

    client.connectionMessage = MqttConnectMessage()
        .withClientIdentifier(clientId)
        .startClean()
        .withWillQos(MqttQos.atMostOnce);

    _client = client;

    try {
      await client.connect();
      if (client.connectionStatus?.state == MqttConnectionState.connected) {
        _emitStatus(MqttLinkStatus.connected, 'Connected · ${config.cleanRoomId}');
      } else {
        final code = client.connectionStatus?.returnCode?.name ?? 'refused';
        _emitStatus(MqttLinkStatus.error, 'Broker rejected ($code)');
        client.disconnect();
      }
    } catch (e) {
      _emitStatus(MqttLinkStatus.error, 'Connection failed: ${e.toString()}');
      try {
        client.disconnect();
      } catch (_) {}
    }
  }

  bool publishTelemetry({
    required List<BoothSubject> subjects,
    required ControlMode mode,
    String? cameraPreset,
  }) {
    final client = _client;
    if (client == null ||
        client.connectionStatus?.state != MqttConnectionState.connected) {
      return false;
    }

    final payloadMap = <String, dynamic>{
      'version': 1,
      'timestamp': DateTime.now().millisecondsSinceEpoch,
      'mode': mode == ControlMode.camera ? 'camera' : 'manual',
      'booth': {'widthMeters': 8.8, 'depthMeters': 5.8},
      'count': subjects.length,
      'people': subjects.map((s) => s.toJson()).toList(),
    };

    if (cameraPreset != null && cameraPreset.isNotEmpty) {
      payloadMap['cameraPreset'] = cameraPreset;
    }

    final builder = MqttClientPayloadBuilder();
    builder.addUTF8String(jsonEncode(payloadMap));

    try {
      client.publishMessage(
        _config.topic,
        MqttQos.atMostOnce,
        builder.payload!,
        retain: false,
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  void disconnect() {
    final existing = _client;
    _client = null;
    if (existing != null) {
      try {
        existing.disconnect();
      } catch (_) {}
    }
  }

  void _emitStatus(MqttLinkStatus status, String message) {
    _status = status;
    _statusMessage = message;
    onStatusChanged?.call(status, message);
  }
}
