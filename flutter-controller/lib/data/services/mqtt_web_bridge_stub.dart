import '../../domain/models/booth_models.dart';

bool get isAvailable => false;

Future<void> connect({
  required MqttConfig config,
  required void Function(MqttLinkStatus status, String message) onStatus,
}) async {}

bool publish({
  required String topic,
  required String payload,
  required bool qos1,
}) =>
    false;

void disconnect() {}
