import 'package:mqtt_client/mqtt_browser_client.dart';
import 'package:mqtt_client/mqtt_client.dart';
import '../../domain/models/booth_models.dart';

MqttClient createClient(MqttConfig config, String clientId) {
  final wsPort = config.transport == MqttTransport.wss ? config.port : 8084;
  final wsUrl = 'wss://${config.host}:$wsPort${config.wsPath}';
  final client = MqttBrowserClient.withPort(wsUrl, clientId, wsPort);
  client.websocketProtocols = MqttClientConstants.protocolsSingleDefault;
  return client;
}
