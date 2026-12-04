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
      name: 'EMQX Public (WSS 8084)',
      host: 'broker.emqx.io',
      port: 8084,
      transport: MqttTransport.wss,
      wsPath: '/mqtt',
    ),
    BrokerPreset(
      id: 'mosquitto_wss',
      name: 'Mosquitto Public (WSS 8081 — Fast)',
      host: 'test.mosquitto.org',
      port: 8081,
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
      name: 'EMQX Public (TCP 1883 — Native)',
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
  final double x;
  final double y;
  final double heartRate;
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

/// Presenter standing inside the illuminated corridor between the rear wall
/// screens and the back of the 3 monolithic demo tables.
class BoothPresenter {
  const BoothPresenter({
    required this.id,
    required this.label,
    required this.x,
    this.y = 0.5,
  });

  final String id;
  final String label;

  /// Horizontal position behind Bays 1..3 in [0.0..1.0].
  final double x;

  /// Corridor depth in [0.0..1.0] (0 near screens, 1 near back of tables).
  final double y;

  BoothPresenter copyWith({
    String? id,
    String? label,
    double? x,
    double? y,
  }) {
    return BoothPresenter(
      id: id ?? this.id,
      label: label ?? this.label,
      x: x ?? this.x,
      y: y ?? this.y,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'label': label,
        'x': double.parse(x.clamp(0.05, 0.95).toStringAsFixed(3)),
        'y': double.parse(y.clamp(0.08, 0.92).toStringAsFixed(3)),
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
  final double left;
  final double top;
  final double right;
  final double bottom;
  final int heartRate;
  final int respirationRate;
}
