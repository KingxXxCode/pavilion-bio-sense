import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:mqtt_client/mqtt_client.dart';

import '../../domain/models/booth_models.dart';
import 'mqtt_client_factory.dart';
import 'mqtt_web_bridge.dart';

class MqttPublisherService {
  MqttClient? _client;
  MqttConfig _config = const MqttConfig();
  bool _usingWebBridge = false;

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

    // On Flutter Web, prefer our native MQTT.js bridge (identical engine to Three.js visualizer!)
    if (kIsWeb && isWebMqttBridgeAvailable) {
      _usingWebBridge = true;
      await webMqttConnect(
        config: config,
        onStatus: (status, msg) => _emitStatus(status, msg),
      );
      return;
    }

    _usingWebBridge = false;
    final rand = Random();
    final suffix =
        List.generate(8, (_) => rand.nextInt(16).toRadixString(16)).join();
    final clientId = 'booth_ctrl_$suffix';

    final client = createPlatformMqttClient(config, clientId);
    client.setProtocolV311();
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
    required List<BoothPresenter> presenters,
    required ControlMode mode,
    String? cameraPreset,
    String? screenMode,
    bool? videoMuted,
    bool reliable = false,
  }) {
    final payloadMap = <String, dynamic>{
      'version': 2,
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

    if (_usingWebBridge) {
      return webMqttPublish(
        topic: _config.topic,
        payload: encoded,
        qos1: reliable,
      );
    }

    final client = _client;
    if (client == null ||
        client.connectionStatus?.state != MqttConnectionState.connected) {
      return false;
    }

    final builder = MqttClientPayloadBuilder();
    builder.addUTF8String(encoded);

    try {
      client.publishMessage(
        _config.topic,
        reliable ? MqttQos.atLeastOnce : MqttQos.atMostOnce,
        builder.payload!,
        retain: false,
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  void disconnect() {
    if (_usingWebBridge) {
      webMqttDisconnect();
      _usingWebBridge = false;
    }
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
