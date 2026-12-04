import 'package:flutter/material.dart';

import 'data/repositories/config_repository.dart';
import 'data/services/mqtt_publisher_service.dart';
import 'ui/core/app_theme.dart';
import 'ui/features/controller/view_models/booth_controller_view_model.dart';
import 'ui/features/controller/views/controller_shell_screen.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const PavilionBioSenseApp());
}

class PavilionBioSenseApp extends StatefulWidget {
  const PavilionBioSenseApp({super.key});

  @override
  State<PavilionBioSenseApp> createState() => _PavilionBioSenseAppState();
}

class _PavilionBioSenseAppState extends State<PavilionBioSenseApp> {
  late final BoothControllerViewModel _viewModel;

  @override
  void initState() {
    super.initState();
    _viewModel = BoothControllerViewModel(
      configRepository: ConfigRepository(),
      mqttService: MqttPublisherService(),
    )..initialize();
  }

  @override
  void dispose() {
    _viewModel.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Pavilion Bio-Sense Controller',
      debugShowCheckedModeBanner: false,
      theme: buildPavilionTheme(),
      home: ControllerShellScreen(viewModel: _viewModel),
    );
  }
}
