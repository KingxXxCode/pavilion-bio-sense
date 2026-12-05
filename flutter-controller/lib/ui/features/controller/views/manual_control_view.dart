import 'package:flutter/material.dart';

import 'package:booth_vitals_controller/ui/core/app_theme.dart';
import '../view_models/booth_controller_view_model.dart';
import 'booth_floor_map.dart';

class ManualControlView extends StatefulWidget {
  const ManualControlView({super.key, required this.viewModel});

  final BoothControllerViewModel viewModel;

  @override
  State<ManualControlView> createState() => _ManualControlViewState();
}

class _ManualControlViewState extends State<ManualControlView> {
  bool _draggingMapToken = false;

  static const Color _gold = Color(0xFFF6BE58);

  @override
  Widget build(BuildContext context) {
    final vm = widget.viewModel;
    final selected = vm.selectedSubject;
    final subjects = vm.manualSubjects;
    final presenters = vm.presenters;

    return SingleChildScrollView(
      physics: _draggingMapToken
          ? const NeverScrollableScrollPhysics()
          : const BouncingScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Top action strip: Visitors + Presenters quick controls
          Row(
            children: [
              Text(
                'Patients (${subjects.length})',
                style: const TextStyle(
                  fontSize: 14.5,
                  fontWeight: FontWeight.w600,
                  color: AppColors.alabaster,
                ),
              ),
              const Spacer(),
              _CompactActionButton(
                icon: Icons.person_add_alt_1_rounded,
                label: '+ Patient',
                accent: AppColors.cyan,
                onTap: vm.addRandomSubject,
              ),
              const SizedBox(width: 8),
              _CompactActionButton(
                icon: Icons.layers_clear_rounded,
                label: 'Clear',
                accent: AppColors.slate,
                onTap: vm.clearManualSubjects,
              ),
            ],
          ),
          const SizedBox(height: 10),

          // Interactive Booth Floor Map with Gold Presenter Corridor + Cyan Visitor Zone
          SizedBox(
            height: 325,
            child: BoothFloorMap(
              subjects: subjects,
              presenters: presenters,
              selectedSubjectId: selected?.id,
              selectedPresenterId: vm.selectedPresenterId,
              onSelectSubject: vm.selectSubject,
              onAddSubjectAt: vm.addSubjectAt,
              onMoveSubject: vm.moveSubject,
              onSelectPresenter: vm.selectPresenter,
              onAddPresenterAt: vm.addPresenterAt,
              onMovePresenter: vm.movePresenter,
              onDragActiveChanged: (active) {
                if (_draggingMapToken != active) {
                  setState(() => _draggingMapToken = active);
                }
                if (!active) {
                  vm.flushLiveState();
                }
              },
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Gold corridor = Presenters behind tables. Blue grid = Patients. Tap to spawn or drag live.',
            style: TextStyle(fontSize: 11.5, color: AppColors.slate),
          ),
          const SizedBox(height: 12),

          // Dedicated Presenters Standing Behind Tables Control Card
          Card(
            margin: EdgeInsets.zero,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Container(
                        width: 9,
                        height: 9,
                        decoration: const BoxDecoration(
                          shape: BoxShape.circle,
                          color: _gold,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        'Presenters Behind Tables (${presenters.length})',
                        style: const TextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFFFFE5A3),
                        ),
                      ),
                      const Spacer(),
                      IconButton.outlined(
                        visualDensity: VisualDensity.compact,
                        tooltip: 'Remove presenter',
                        onPressed:
                            presenters.isEmpty ? null : vm.removeLastPresenter,
                        icon: const Icon(Icons.remove_rounded, size: 18),
                      ),
                      const SizedBox(width: 6),
                      IconButton.filledTonal(
                        visualDensity: VisualDensity.compact,
                        style: IconButton.styleFrom(
                          backgroundColor: _gold.withValues(alpha: 0.2),
                          foregroundColor: _gold,
                        ),
                        tooltip: 'Add presenter behind table',
                        onPressed: presenters.length >= 6
                            ? null
                            : vm.addPresenterAuto,
                        icon: const Icon(Icons.add_rounded, size: 18),
                      ),
                    ],
                  ),
                  if (vm.selectedPresenter != null) ...[
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Text(
                          '${vm.selectedPresenter!.label} Position',
                          style: const TextStyle(
                              fontSize: 12, color: AppColors.slate),
                        ),
                        const Spacer(),
                        TextButton.icon(
                          style: TextButton.styleFrom(
                            foregroundColor: AppColors.coral,
                            visualDensity: VisualDensity.compact,
                          ),
                          onPressed: () =>
                              vm.removePresenter(vm.selectedPresenter!.id),
                          icon: const Icon(Icons.close_rounded, size: 15),
                          label: const Text('Remove',
                              style: TextStyle(fontSize: 11.5)),
                        ),
                      ],
                    ),
                    SliderTheme(
                      data: SliderTheme.of(context).copyWith(
                        activeTrackColor: _gold,
                        thumbColor: const Color(0xFFFFE5A3),
                      ),
                      child: Slider(
                        value: vm.selectedPresenter!.x.clamp(0.05, 0.95),
                        min: 0.05,
                        max: 0.95,
                        onChanged: (v) => vm.movePresenter(
                          vm.selectedPresenter!.id,
                          v,
                          vm.selectedPresenter!.y,
                        ),
                        onChangeEnd: (_) => vm.flushLiveState(),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),

          // Selected visitor real-time vitals card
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
                          tooltip: 'Remove patient',
                          icon: const Icon(
                            Icons.delete_outline_rounded,
                            size: 20,
                            color: AppColors.coral,
                          ),
                          onPressed: () => vm.removeSubject(selected.id),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),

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
                            vm.updateSelectedVitals(heartRate: v),
                        onChangeEnd: (_) => vm.flushLiveState(),
                      ),
                    ),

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
                            vm.updateSelectedVitals(respirationRate: v),
                        onChangeEnd: (_) => vm.flushLiveState(),
                      ),
                    ),

                    const SizedBox(height: 4),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        _VitalPresetChip(
                          label: 'Calm 62/12',
                          onTap: () => vm.updateSelectedVitals(
                            heartRate: 62,
                            respirationRate: 12,
                          ),
                        ),
                        _VitalPresetChip(
                          label: 'Normal 76/16',
                          onTap: () => vm.updateSelectedVitals(
                            heartRate: 76,
                            respirationRate: 16,
                          ),
                        ),
                        _VitalPresetChip(
                          label: 'Active 104/22',
                          onTap: () => vm.updateSelectedVitals(
                            heartRate: 104,
                            respirationRate: 22,
                          ),
                        ),
                        _VitalPresetChip(
                          label: 'Elevated 134/29',
                          onTap: () => vm.updateSelectedVitals(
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
            const SizedBox(height: 12),
          ],

          // Demo scenarios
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
                            value: vm.naturalDriftEnabled,
                            activeTrackColor: AppColors.cyan,
                            onChanged: vm.toggleNaturalDrift,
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
                        onTap: () => vm.applyScenario('solo'),
                      ),
                      _ScenarioChip(
                        label: '2 Patients',
                        onTap: () => vm.applyScenario('duo'),
                      ),
                      _ScenarioChip(
                        label: 'Busy Booth (4)',
                        onTap: () => vm.applyScenario('crowd'),
                      ),
                      _ScenarioChip(
                        label: 'Stress Compare',
                        onTap: () => vm.applyScenario('stress'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),

          // Remote 3D Camera & Wall Screen Mode Control
          Card(
            margin: EdgeInsets.zero,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Expanded(
                        child: Text(
                          'Remote 3D Camera & Wall Screens',
                          style: TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      _CompactActionButton(
                        icon: vm.videoMuted
                            ? Icons.volume_off_rounded
                            : Icons.volume_up_rounded,
                        label: vm.videoMuted ? 'Unmute Video' : 'Mute Video',
                        accent:
                            vm.videoMuted ? AppColors.amber : AppColors.cyan,
                        onTap: vm.toggleVideoMuted,
                      ),
                    ],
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
                          selected: vm.cameraPreset == entry.$1,
                          selectedColor: AppColors.cyan.withValues(alpha: 0.22),
                          labelStyle: TextStyle(
                            color: vm.cameraPreset == entry.$1
                                ? AppColors.cyan
                                : AppColors.alabaster,
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                          side: BorderSide(
                            color: vm.cameraPreset == entry.$1
                                ? AppColors.cyan
                                : AppColors.hairline,
                          ),
                          backgroundColor: AppColors.surfaceRaised,
                          onSelected: (_) => vm.setCameraPreset(entry.$1),
                        ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final mode in const [
                        ('video', 'HAYAT Video'),
                        ('hybrid', 'Video + Telemetry'),
                        ('telemetry', 'Live Telemetry'),
                      ])
                        ChoiceChip(
                          label: Text(mode.$2),
                          selected: vm.screenMode == mode.$1,
                          selectedColor: AppColors.mint.withValues(alpha: 0.2),
                          labelStyle: TextStyle(
                            color: vm.screenMode == mode.$1
                                ? AppColors.mint
                                : AppColors.alabaster,
                            fontSize: 11.5,
                            fontWeight: FontWeight.w600,
                          ),
                          side: BorderSide(
                            color: vm.screenMode == mode.$1
                                ? AppColors.mint
                                : AppColors.hairline,
                          ),
                          backgroundColor: AppColors.surfaceRaised,
                          onSelected: (_) => vm.setScreenMode(mode.$1),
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
