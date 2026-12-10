// 로그인 이메일 대소문자 — 같은 주소의 대소문자만 다른 계정이 생기면 이력이 분리된다.
import { test, expect } from "vitest";
import { httpFixture } from "./_http.fixture.ts";
import { authConfig } from "../src/auth.ts";

test("sign-in reuses a mixed-case member instead of creating a duplicate", async () => {
  const { db, env } = httpFixture();
  try {
    db.prepare(
      "INSERT INTO members (id, email, name) VALUES ('m1', 'Guest@Example.net', '기존회원')",
    ).run();
    env.AUTH_ALLOWED_EMAILS = "guest@example.net";
    const config = authConfig(env);

    const allowed = await config.callbacks!.signIn!({
      user: { id: "google", email: "guest@example.net", name: "Guest" },
      account: null,
      profile: { email_verified: true },
    } as never);
    expect(allowed).toBe(true);

    const rows = db
      .prepare("SELECT id, email FROM members ORDER BY id")
      .all() as { id: string; email: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe("m1");

    const token = await config.callbacks!.jwt!({
      token: {},
      user: { email: "guest@example.net" },
    } as never);
    expect(token?.sub).toBe("m1");
  } finally {
    db.close();
  }
});

test("members table rejects a case-variant duplicate email", () => {
  const { db } = httpFixture();
  try {
    db.prepare(
      "INSERT INTO members (email, name) VALUES ('Guest@Example.net', '기존회원')",
    ).run();
    expect(() =>
      db
        .prepare("INSERT INTO members (email, name) VALUES ('guest@example.net', '중복')")
        .run(),
    ).toThrow();
  } finally {
    db.close();
  }
});
