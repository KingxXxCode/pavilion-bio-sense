import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import '../../domain/models/booth_models.dart';

/// Native (Android/iOS/Desktop) zero-MQTT HTTPS Port-443 realtime transmitter.
/// Posts telemetry directly to the shared ntfy.sh port-443 channel used by the
/// Three.js Visualizer so strict WiFi/mobile firewalls never block updates.
final String _nativeSenderId =
    'nat_${Random().nextInt(1 << 30).toRadixString(36)}';

String _cleanRoom = 'qu-pavilion-2026';
String _ntfyTopic = 'pbs_v3_hayat_qu_pavilion_2026';
int _seq = 0;
DateTime? _lastPostAt;
DateTime? _lastHeartbeatAt;
HttpClient? _httpClient;

String _sanitizeRoom(String raw) {
  final cleaned = raw
      .trim()
      .toLowerCase()
      .replaceAll(RegExp(r'[^a-z0-9-]+'), '-')
      .replaceAll(RegExp(r'^-+|-+$'), '');
  return cleaned.isEmpty ? 'qu-pavilion-2026' : cleaned;
}

bool get isAvailable => true;

Future<void> connect({
  required MqttConfig config,
  required void Function(MqttLinkStatus status, String message) onStatus,
}) async {
  disconnect();
  _cleanRoom = _sanitizeRoom(config.cleanRoomId);
  _ntfyTopic = 'pbs_v3_hayat_${_cleanRoom.replaceAll('-', '_')}';
  _httpClient = HttpClient()..connectionTimeout = const Duration(seconds: 6);
  onStatus(MqttLinkStatus.connected, 'HTTPS-443 Live · $_cleanRoom');
}

bool publish({
  required String payload,
  required bool important,
  required bool isHeartbeat,
}) {
  final client = _httpClient;
  if (client == null) return false;

  final now = DateTime.now();
  if (isHeartbeat &&
      _lastHeartbeatAt != null &&
      now.difference(_lastHeartbeatAt!).inSeconds < 12) {
    return false;
  }
  final minGapMs = important ? 160 : 700;
  if (_lastPostAt != null &&
      now.difference(_lastPostAt!).inMilliseconds < minGapMs) {
    return false;
  }

  _lastPostAt = now;
  if (isHeartbeat) _lastHeartbeatAt = now;

  try {
    final map = jsonDecode(payload) as Map<String, dynamic>;
    _seq += 1;
    map['senderId'] = _nativeSenderId;
    map['seq'] = _seq;
    final body = jsonEncode(map);
    final uri = Uri.https('ntfy.sh', '/$_ntfyTopic');

    unawaited(
      client.postUrl(uri).then((req) async {
        req.headers.set(HttpHeaders.contentTypeHeader, 'text/plain;charset=UTF-8');
        req.write(body);
        final res = await req.close();
        await res.drain<void>();
      }).catchError((_) {}),
    );
    return true;
  } catch (_) {
    return false;
  }
}

void disconnect() {
  _httpClient?.close(force: true);
  _httpClient = null;
}
