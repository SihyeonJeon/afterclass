/** Pure data: no DOM, no network. Used by the Runner's emulator, the tests and `npm run build:docs`. */

/**
 * Every public name of Trinket's `sense_hat` package, with what this emulator does (Req 54.1).
 * `tests/core/sense-hat-api.test.ts` reads the names from the fork's own source and fails when one is
 * missing here; `docs/runtime-fidelity.md` prints this table.
 */
export type ApiSupport = "supported" | "unsupported";
export interface ApiGroup {
  owner: string;
  names: Record<string, ApiSupport>;
}
const yes = (names: string[]): Record<string, ApiSupport> => Object.fromEntries(names.map((n) => [n, "supported" as const]));
export const SENSE_HAT_API: readonly ApiGroup[] = [
  {
    owner: "SenseHat",
    names: {
      ...yes([
        "stick", "colour", "color", "has_colour_sensor", "rotation", "set_rotation", "flip_h", "flip_v",
        "set_pixels", "get_pixels", "set_pixel", "get_pixel", "clear", "show_message", "show_letter",
        "gamma", "gamma_reset", "low_light",
        "get_humidity", "humidity", "get_temperature_from_humidity", "get_temperature_from_pressure",
        "get_temperature", "temp", "temperature", "get_pressure", "pressure",
        "set_imu_config", "get_orientation_radians", "orientation_radians", "get_orientation_degrees",
        "get_orientation", "orientation", "get_compass", "compass", "get_compass_raw", "compass_raw",
        "get_gyroscope", "gyro", "gyroscope", "get_gyroscope_raw", "gyro_raw", "gyroscope_raw",
        "get_accelerometer", "accel", "accelerometer", "get_accelerometer_raw", "accel_raw", "accelerometer_raw",
      ]),
      // `motion` needs a MotionSensor class the fork never defines, so it fails there too. `load_image` reads a file.
      motion: "unsupported",
      load_image: "unsupported",
    },
  },
  {
    owner: "SenseStick",
    names: yes([
      "close", "get_events", "wait_for_event", "direction_up", "direction_down", "direction_left", "direction_right",
      "direction_middle", "direction_any",
    ]),
  },
  {
    owner: "module",
    names: yes([
      "SenseHat", "AstroPi", "SenseStick", "InputEvent", "DIRECTION_UP", "DIRECTION_DOWN", "DIRECTION_LEFT",
      "DIRECTION_RIGHT", "DIRECTION_MIDDLE", "ACTION_PRESSED", "ACTION_RELEASED", "ACTION_HELD",
    ]),
  },
];

