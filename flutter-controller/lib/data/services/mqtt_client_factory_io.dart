import 'package:mqtt_client/mqtt_client.dart';
import 'package:mqtt_client/mqtt_server_client.dart';
import '../../domain/models/booth_models.dart';

MqttClient createClient(MqttConfig config, String clientId) {
  if (config.transport == MqttTransport.wss) {
    final client = MqttServerClient.withPort(
      config.serverUri,
      clientId,
      config.port,
    );
    client.useWebSocket = true;
    client.websocketProtocols = MqttClientConstants.protocolsSingleDefault;
    return client;
  }

  final client = MqttServerClient.withPort(
    config.host,
    clientId,
    config.port,
  );
  client.useWebSocket = false;
  return client;
}
