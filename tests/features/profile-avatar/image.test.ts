import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AVATAR_ERRORS,
  cropAvatar,
  initialCrop,
  MAX_BYTES,
  moveCrop,
  resizeCrop,
  validateAvatar,
} from "@/features/profile-avatar/lib/image";

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const jpeg = new Uint8Array([255, 216, 255]);
const imageFile = (bytes = png, type = "image/png") => new File([bytes], "avatar", { type });

const mockBitmap = (width: number, height: number) => {
  const bitmap = { width, height, close: vi.fn() };
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
  return bitmap;
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("avatar validation", () => {
  it.each([
    [png, 200, 1024, "image/png"],
    [jpeg, 1024, 200, "image/jpeg"],
  ] as const)("validates image bytes and accepts inclusive side limits", async (bytes, width, height, type) => {
    const bitmap = mockBitmap(width, height);

    await expect(validateAvatar(imageFile(bytes, ""))).resolves.toMatchObject({ width, height, file: { type } });
    expect(bitmap.close).toHaveBeenCalledOnce();
  });

  it("rejects a disguised unsupported file before decoding", async () => {
    mockBitmap(300, 300);
    await expect(validateAvatar(imageFile(new Uint8Array([72, 84, 77, 76])))).rejects.toThrow(
      AVATAR_ERRORS.UNSUPPORTED_FORMAT,
    );
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it("accepts exactly 5 MiB and rejects a file one byte larger", async () => {
    mockBitmap(300, 300);
    const data = new Uint8Array(MAX_BYTES + 1);
    data.set(png);

    await expect(validateAvatar(imageFile(data.subarray(0, MAX_BYTES)))).resolves.toMatchObject({ width: 300 });
    await expect(validateAvatar(imageFile(data))).rejects.toThrow(AVATAR_ERRORS.FILE_TOO_LARGE);
  });

  it.each([
    [199, 300],
    [300, 199],
    [1025, 600],
    [600, 1025],
  ])("rejects dimensions %i×%i", async (width, height) => {
    mockBitmap(width, height);
    await expect(validateAvatar(imageFile())).rejects.toThrow(AVATAR_ERRORS.INVALID_IMAGE_DIMENSIONS);
  });

  it("reports an undecodable image", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("decode")));
    await expect(validateAvatar(imageFile())).rejects.toThrow(AVATAR_ERRORS.FILE_CORRUPTED);
  });
});

describe("avatar crop", () => {
  it("starts with the whole square and can shrink and move it within the image", () => {
    const size = { width: 400, height: 400 };
    const crop = initialCrop(size);
    expect(crop).toEqual({ x: 0, y: 0, side: 400 });

    const smaller = resizeCrop(crop, size, "se", -80);
    expect(smaller).toEqual({ x: 0, y: 0, side: 320 });
    expect(moveCrop(smaller, size, 45, 80)).toEqual({ x: 45, y: 80, side: 320 });
  });

  it.each([
    { width: 600, height: 300 },
    { width: 300, height: 600 },
  ])("moves and resizes $width×$height", (size) => {
    const crop = initialCrop(size);
    expect(moveCrop(crop, size, -1000, 1000)).toEqual({ x: 0, y: size.height - crop.side, side: crop.side });

    const smaller = resizeCrop(crop, size, "nw", -1000);
    expect(smaller).toEqual({ x: crop.x + crop.side - 200, y: crop.y + crop.side - 200, side: 200 });

    const larger = resizeCrop(crop, size, "se", 1000);
    expect(larger).toEqual({ x: crop.x, y: crop.y, side: Math.min(size.width - crop.x, size.height - crop.y) });
  });

  it("encodes the selected source pixels into a square file", async () => {
    const bitmap = mockBitmap(800, 600);
    const drawImage = vi.fn();
    const original = imageFile();
    const output = new Blob([png], { type: "image/png" });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, done) {
      expect([this.width, this.height]).toEqual([260, 260]);
      done(output);
    });

    const result = await cropAvatar({ file: original, width: 800, height: 600 }, { x: 70, y: 120, side: 260 });

    expect(drawImage).toHaveBeenCalledWith(bitmap, 70, 120, 260, 260, 0, 0, 260, 260);
    expect(result).not.toBe(original);
    expect(result.type).toBe("image/png");
    expect(bitmap.close).toHaveBeenCalledOnce();
  });
});
