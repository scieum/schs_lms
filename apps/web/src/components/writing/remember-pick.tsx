"use client";
import { useEffect } from "react";

/** 글 짓기에서 마지막으로 본 자리를 쿠키에 (이름은 lib/domain/compose 의 SETUK_PICK_COOKIE) */
export function RememberPick({ name, value }: { name: string; value: string }) {
  useEffect(() => {
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; samesite=lax`;
  }, [name, value]);
  return null;
}
