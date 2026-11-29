import {
  captureSceneImage,
  type EncodedPresetImage,
} from "@/scene/capture-scene-image";

/** The scene's image for a preset, or nothing when it cannot be captured (no scene mounted, an encoder that fails, an
 *  image that does not fit the cap): the dialogs tell that as a failed save, never as an error. */
export async function captureOrNothing(): Promise<
  EncodedPresetImage | undefined
> {
  try {
    return await captureSceneImage();
  } catch {
    return undefined;
  }
}
