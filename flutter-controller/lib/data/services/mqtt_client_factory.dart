import 'package:mqtt_client/mqtt_client.dart';
import '../../domain/models/booth_models.dart';

import 'mqtt_client_factory_io.dart'
    if (dart.library.js_interop) 'mqtt_client_factory_web.dart'
    if (dart.library.html) 'mqtt_client_factory_web.dart' as platform_factory;

MqttClient createPlatformMqttClient(MqttConfig config, String clientId) {
  return platform_factory.createClient(config, clientId);
}
