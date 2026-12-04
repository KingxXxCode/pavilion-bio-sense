enum ControlMode { manual, camera }

enum CameraDetectorType { faces, objects }

enum VitalProfile { calm, normal, mixed, elevated }

enum MqttTransport { wss, tcp }

enum MqttLinkStatus { disconnected, connecting, connected, error }

class BrokerPreset {
  const BrokerPreset({
    required this.id,
    required this.name,
    required this.host,
    required this.port,
    required this.transport,
    this.wsPath = '/mqtt',
  });

  final String id;
  final String name;
  final String host;
  final int port;
  final MqttTransport transport;
  final String wsPath;

  String get displayUrl => transport == MqttTransport.wss
      ? 'wss://$host:$port$wsPath'
      : 'mqtt://$host:$port';

  static const List<BrokerPreset> defaults = [
    BrokerPreset(
      id: 'emqx_wss',
      name: 'EMQX Public (WSS 8084 — Recommended)',
      host: 'broker.emqx.io',
      port: 8084,
      transport: MqttTransport.wss,
      wsPath: '/mqtt',
    ),
    BrokerPreset(
      id: 'hivemq_wss',
      name: 'HiveMQ Public (WSS 8884)',
      host: 'broker.hivemq.com',
      port: 8884,
      transport: MqttTransport.wss,
      wsPath: '/mqtt',
    ),
    BrokerPreset(
      id: 'emqx_tcp',
      name: 'EMQX Public (TCP 1883)',
      host: 'broker.emqx.io',
      port: 1883,
      transport: MqttTransport.tcp,
    ),
  ];
}

class MqttConfig {
  const MqttConfig({
    this.host = 'broker.emqx.io',
    this.port = 8084,
    this.transport = MqttTransport.wss,
    this.wsPath = '/mqtt',
    this.roomId = 'qu-pavilion-2026',
  });

  final String host;
  final int port;
  final MqttTransport transport;
  final String wsPath;
  final String roomId;

  String get cleanRoomId {
    final trimmed = roomId.trim().replaceAll(RegExp(r'^/+|/+$'), '');
    return trimmed.isEmpty ? 'qu-pavilion-2026' : trimmed;
  }

  String get topic => 'booth/vitals/live/$cleanRoomId';

  String get serverUri => transport == MqttTransport.wss
      ? 'wss://$host:$port$wsPath'
      : host;

  String get webVisualizerQueryUrl =>
      '?room=$cleanRoomId&broker=${Uri.encodeComponent('wss://$host:${transport == MqttTransport.wss ? port : 8084}$wsPath')}';

  MqttConfig copyWith({
    String? host,
    int? port,
    MqttTransport? transport,
    String? wsPath,
    String? roomId,
  }) {
    return MqttConfig(
      host: host ?? this.host,
      port: port ?? this.port,
      transport: transport ?? this.transport,
      wsPath: wsPath ?? this.wsPath,
      roomId: roomId ?? this.roomId,
    );
  }
}

class BoothSubject {
  const BoothSubject({
    required this.id,
    required this.label,
    required this.x,
    required this.y,
    required this.heartRate,
    required this.respirationRate,
    this.confidence = 0.96,
  });

  final String id;
  final String label;

  /// Normalized floor X in [0.0..1.0] (left Bay 1 -> right Bay 3).
  final double x;

  /// Normalized floor Y in [0.0..1.0] (0.0 near tables -> 1.0 open entrance).
  final double y;

  /// Beats per minute (45..180).
  final double heartRate;

  /// Breaths per minute (6..40).
  final double respirationRate;

  final double confidence;

  String get vitalState {
    if (heartRate >= 115 || respirationRate >= 26) return 'elevated';
    if (heartRate >= 95 || respirationRate >= 21) return 'active';
    if (heartRate <= 64 && respirationRate <= 14) return 'calm';
    return 'nominal';
  }

  BoothSubject copyWith({
    String? id,
    String? label,
    double? x,
    double? y,
    double? heartRate,
    double? respirationRate,
    double? confidence,
  }) {
    return BoothSubject(
      id: id ?? this.id,
      label: label ?? this.label,
      x: x ?? this.x,
      y: y ?? this.y,
      heartRate: heartRate ?? this.heartRate,
      respirationRate: respirationRate ?? this.respirationRate,
      confidence: confidence ?? this.confidence,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'label': label,
        'x': double.parse(x.clamp(0.03, 0.97).toStringAsFixed(3)),
        'y': double.parse(y.clamp(0.05, 0.95).toStringAsFixed(3)),
        'heartRate': heartRate.round(),
        'respirationRate': respirationRate.round(),
        'confidence': double.parse(confidence.toStringAsFixed(2)),
        'state': vitalState,
      };
}

class DetectedBox {
  const DetectedBox({
    required this.subjectId,
    required this.label,
    required this.left,
    required this.top,
    required this.right,
    required this.bottom,
    required this.heartRate,
    required this.respirationRate,
  });

  final String subjectId;
  final String label;

  /// Normalized coordinates [0..1] in display space.
  final double left;
  final double top;
  final double right;
  final double bottom;
  final int heartRate;
  final int respirationRate;
}
