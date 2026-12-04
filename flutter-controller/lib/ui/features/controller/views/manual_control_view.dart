import 'package:flutter/material.dart';

import 'package:booth_vitals_controller/ui/core/app_theme.dart';
import '../view_models/booth_controller_view_model.dart';
import 'booth_floor_map.dart';

class ManualControlView extends StatelessWidget {
  const ManualControlView({super.key, required this.viewModel});

  final BoothControllerViewModel viewModel;

  @override
  Widget build(BuildContext context) {
    final selected = viewModel.selectedSubject;
    final subjects = viewModel.manualSubjects;

    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 28),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Quick top row: count + add/clear + organic drift switch
          Row(
            children: [
              Text(
                'Booth Floor (${subjects.length})',
                style: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w600,
                  color: AppColors.alabaster,
                ),
              ),
              const Spacer(),
              _CompactActionButton(
                icon: Icons.person_add_alt_1_rounded,
                label: 'Add',
                accent: AppColors.cyan,
                onTap: viewModel.addRandomSubject,
              ),
              const SizedBox(width: 8),
              _CompactActionButton(
                icon: Icons.layers_clear_rounded,
                label: 'Clear',
                accent: AppColors.slate,
                onTap: viewModel.clearManualSubjects,
              ),
            ],
          ),
          const SizedBox(height: 10),

          // Interactive 2D Booth Floor Map matching the venue tables & screens
          SizedBox(
            height: 278,
            child: BoothFloorMap(
              subjects: subjects,
              selectedId: selected?.id,
              onSelect: viewModel.selectSubject,
              onAddAt: viewModel.addSubjectAt,
              onMove: viewModel.moveSubject,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Tap empty floor to add a visitor. Drag tokens live to move them on the 3D screen.',
            style: TextStyle(fontSize: 11.5, color: AppColors.slate),
          ),
          const SizedBox(height: 14),

          // Selected subject real-time vitals card
          if (selected != null) ...[
            Card(
              margin: EdgeInsets.zero,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 14, 14, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 9,
                          height: 9,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: AppColors.forHeartRate(selected.heartRate),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          selected.label,
                          style: const TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          selected.vitalState,
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: AppColors.forHeartRate(selected.heartRate),
                          ),
                        ),
                        const Spacer(),
                        IconButton(
                          visualDensity: VisualDensity.compact,
                          tooltip: 'Remove subject',
                          icon: const Icon(
                            Icons.delete_outline_rounded,
                            size: 20,
                            color: AppColors.coral,
                          ),
                          onPressed: () => viewModel.removeSubject(selected.id),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),

                    // Heart Rate Slider
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Row(
                          children: [
                            Icon(Icons.favorite_rounded,
                                size: 16, color: AppColors.coral),
                            SizedBox(width: 6),
                            Text(
                              'Heart Rate',
                              style: TextStyle(
                                  fontSize: 13, color: AppColors.slate),
                            ),
                          ],
                        ),
                        Text(
                          '${selected.heartRate.round()} bpm',
                          style: const TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w700,
                            color: AppColors.coral,
                          ),
                        ),
                      ],
                    ),
                    SliderTheme(
                      data: SliderTheme.of(context).copyWith(
                        activeTrackColor: AppColors.coral,
                        thumbColor: AppColors.alabaster,
                      ),
                      child: Slider(
                        value: selected.heartRate.clamp(45.0, 175.0),
                        min: 45,
                        max: 175,
                        onChanged: (v) =>
                            viewModel.updateSelectedVitals(heartRate: v),
                      ),
                    ),

                    // Respiration Rate Slider
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Row(
                          children: [
                            Icon(Icons.air_rounded,
                                size: 16, color: AppColors.mint),
                            SizedBox(width: 6),
                            Text(
                              'Respiration Rate',
                              style: TextStyle(
                                  fontSize: 13, color: AppColors.slate),
                            ),
                          ],
                        ),
                        Text(
                          '${selected.respirationRate.round()} rpm',
                          style: const TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w700,
                            color: AppColors.mint,
                          ),
                        ),
                      ],
                    ),
                    SliderTheme(
                      data: SliderTheme.of(context).copyWith(
                        activeTrackColor: AppColors.mint,
                        thumbColor: AppColors.alabaster,
                      ),
                      child: Slider(
                        value: selected.respirationRate.clamp(6.0, 38.0),
                        min: 6,
                        max: 38,
                        onChanged: (v) =>
                            viewModel.updateSelectedVitals(respirationRate: v),
                      ),
                    ),

                    // One-tap vital presets for the selected subject
                    const SizedBox(height: 4),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        _VitalPresetChip(
                          label: 'Calm 62/12',
                          onTap: () => viewModel.updateSelectedVitals(
                            heartRate: 62,
                            respirationRate: 12,
                          ),
                        ),
                        _VitalPresetChip(
                          label: 'Normal 76/16',
                          onTap: () => viewModel.updateSelectedVitals(
                            heartRate: 76,
                            respirationRate: 16,
                          ),
                        ),
                        _VitalPresetChip(
                          label: 'Active 104/22',
                          onTap: () => viewModel.updateSelectedVitals(
                            heartRate: 104,
                            respirationRate: 22,
                          ),
                        ),
                        _VitalPresetChip(
                          label: 'Elevated 134/29',
                          onTap: () => viewModel.updateSelectedVitals(
                            heartRate: 134,
                            respirationRate: 29,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 14),
          ],

          // One-tap presentation scenarios
          Card(
            margin: EdgeInsets.zero,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        'Demo Scenarios',
                        style: TextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      Row(
                        children: [
                          const Text(
                            'Organic Drift',
                            style: TextStyle(
                                fontSize: 12, color: AppColors.slate),
                          ),
                          const SizedBox(width: 6),
                          Switch.adaptive(
                            value: viewModel.naturalDriftEnabled,
                            activeTrackColor: AppColors.cyan,
                            onChanged: viewModel.toggleNaturalDrift,
                          ),
                        ],
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      _ScenarioChip(
                        label: 'Solo Bay 1',
                        onTap: () => viewModel.applyScenario('solo'),
                      ),
                      _ScenarioChip(
                        label: '2 Visitors',
                        onTap: () => viewModel.applyScenario('duo'),
                      ),
                      _ScenarioChip(
                        label: 'Busy Booth (4)',
                        onTap: () => viewModel.applyScenario('crowd'),
                      ),
                      _ScenarioChip(
                        label: 'Stress Compare',
                        onTap: () => viewModel.applyScenario('stress'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),

          // Remote 3D Camera Angle Control (switches the laptop's Three.js view live!)
          Card(
            margin: EdgeInsets.zero,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Remote 3D Screen Camera',
                    style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final entry in const [
                        ('hero', 'Hero'),
                        ('orbit', 'Auto Orbit'),
                        ('front', 'Screens'),
                        ('side', 'Side Bay'),
                        ('top', 'Radar Top'),
                      ])
                        ChoiceChip(
                          label: Text(entry.$2),
                          selected: viewModel.cameraPreset == entry.$1,
                          selectedColor: AppColors.cyan.withValues(alpha: 0.22),
                          labelStyle: TextStyle(
                            color: viewModel.cameraPreset == entry.$1
                                ? AppColors.cyan
                                : AppColors.alabaster,
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                          side: BorderSide(
                            color: viewModel.cameraPreset == entry.$1
                                ? AppColors.cyan
                                : AppColors.hairline,
                          ),
                          backgroundColor: AppColors.surfaceRaised,
                          onSelected: (_) => viewModel.setCameraPreset(entry.$1),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _CompactActionButton extends StatelessWidget {
  const _CompactActionButton({
    required this.icon,
    required this.label,
    required this.accent,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final Color accent;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: AppColors.hairline),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 16, color: accent),
            const SizedBox(width: 5),
            Text(
              label,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
                color: accent == AppColors.slate ? AppColors.alabaster : accent,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _VitalPresetChip extends StatelessWidget {
  const _VitalPresetChip({required this.label, required this.onTap});

  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return ActionChip(
      label: Text(label),
      backgroundColor: AppColors.surfaceRaised,
      side: const BorderSide(color: AppColors.hairline),
      labelStyle: const TextStyle(fontSize: 11.5, color: AppColors.alabaster),
      onPressed: onTap,
    );
  }
}

class _ScenarioChip extends StatelessWidget {
  const _ScenarioChip({required this.label, required this.onTap});

  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return ActionChip(
      label: Text(label),
      backgroundColor: AppColors.cyan.withValues(alpha: 0.08),
      side: const BorderSide(color: AppColors.hairline),
      labelStyle: const TextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w600,
        color: AppColors.alabaster,
      ),
      onPressed: onTap,
    );
  }
}
