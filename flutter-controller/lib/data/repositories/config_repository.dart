import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../domain/models/booth_models.dart';

class ConfigRepository {
  static const _kHost = 'mqtt_host';
  static const _kPort = 'mqtt_port';
  static const _kTransport = 'mqtt_transport';
  static const _kWsPath = 'mqtt_ws_path';
  static const _kRoomId = 'realtime_explicit_room_v4';

  Future<MqttConfig> load() async {
    final prefs = await SharedPreferences.getInstance();
    final urlRoom = kIsWeb ? Uri.base.queryParameters['room'] : null;
    final host = prefs.getString(_kHost) ?? 'broker.emqx.io';
    final port = prefs.getInt(_kPort) ?? 8084;
    final transportRaw = prefs.getString(_kTransport) ?? 'wss';
    final wsPath = prefs.getString(_kWsPath) ?? '/mqtt';
    final roomId = (urlRoom != null && urlRoom.trim().isNotEmpty)
        ? urlRoom.trim()
        : (prefs.getString(_kRoomId) ?? 'qu-pavilion-2026');

    return MqttConfig(
      host: host,
      port: port,
      transport: kIsWeb
          ? MqttTransport.wss
          : (transportRaw == 'tcp' ? MqttTransport.tcp : MqttTransport.wss),
      wsPath: wsPath,
      roomId: roomId,
    );
  }

  Future<void> save(MqttConfig config) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kHost, config.host);
    await prefs.setInt(_kPort, config.port);
    await prefs.setString(
      _kTransport,
      config.transport == MqttTransport.tcp ? 'tcp' : 'wss',
    );
    await prefs.setString(_kWsPath, config.wsPath);
    await prefs.setString(_kRoomId, config.cleanRoomId);
  }
}
