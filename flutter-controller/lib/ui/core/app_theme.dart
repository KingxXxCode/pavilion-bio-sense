import 'package:flutter/material.dart';

class AppColors {
  static const Color obsidian = Color(0xFF090B0F);
  static const Color surface = Color(0xFF10151F);
  static const Color surfaceRaised = Color(0xFF161D2B);
  static const Color hairline = Color(0x288CDAFF);
  static const Color cyan = Color(0xFF3CE8FF);
  static const Color mint = Color(0xFF34F5C5);
  static const Color coral = Color(0xFFFF3B6B);
  static const Color amber = Color(0xFFFF9B52);
  static const Color alabaster = Color(0xFFEEF4FA);
  static const Color slate = Color(0xFF8C9CB0);

  static Color forHeartRate(double hr) {
    if (hr >= 115) return coral;
    if (hr >= 95) return amber;
    if (hr <= 62) return mint;
    return cyan;
  }
}

ThemeData buildPavilionTheme() {
  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    scaffoldBackgroundColor: AppColors.obsidian,
    colorScheme: const ColorScheme.dark(
      surface: AppColors.surface,
      primary: AppColors.cyan,
      secondary: AppColors.mint,
      error: AppColors.coral,
      onSurface: AppColors.alabaster,
      onPrimary: Color(0xFF050A11),
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: AppColors.obsidian,
      foregroundColor: AppColors.alabaster,
      elevation: 0,
      centerTitle: false,
    ),
    sliderTheme: SliderThemeData(
      activeTrackColor: AppColors.cyan,
      inactiveTrackColor: Colors.white12,
      thumbColor: AppColors.alabaster,
      overlayColor: AppColors.cyan.withValues(alpha: 0.18),
      trackHeight: 4,
    ),
    cardTheme: CardThemeData(
      color: AppColors.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: AppColors.hairline),
      ),
      elevation: 0,
    ),
  );
}
