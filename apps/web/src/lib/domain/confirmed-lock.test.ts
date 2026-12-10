import { describe, expect, it } from "vitest";
import { spliceRange, splitLocked } from "./confirmed-lock";

describe("확정 글 잠금", () => {
  it("확정본 뒤에 더한 글만 나눈다", () => {
    expect(splitLocked("가나다. 라마바.", "가나다.")).toEqual({ keep: "가나다.", tail: "라마바." });
    expect(splitLocked("  가나다. 라마바. ", " 가나다. ")).toEqual({ keep: "가나다.", tail: "라마바." });
  });
  it("확정본이 없거나 · 같거나 · 앞이 바뀌었으면 잠그지 않는다", () => {
    expect(splitLocked("가나다.", null)).toBeNull();
    expect(splitLocked("가나다.", "가나다.")).toBeNull();
    expect(splitLocked("가나라. 더함.", "가나다.")).toBeNull();
  });
});

describe("고른 부분만 바꾸기", () => {
  it("범위만 바꾼다", () => {
    expect(spliceRange("ABCDE", 1, 3, "xy")).toBe("AxyDE");
    expect(spliceRange("ABCDE", 3, 3, "x")).toBeNull();
    expect(spliceRange("ABCDE", 2, 9, "x")).toBeNull();
  });
});
