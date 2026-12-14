// Save-slot actions for the xiangqi game. The client owns the game state
// shape (board, turn, undo stack, move record, mode/difficulty, settings)
// and serializes it to JSON; the server stores one row so closing and
// reopening the space restores the exact position.

import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { eq } from "drizzle-orm";
import * as schema from "./schema";

const SAVE_ID = 1;

export const Actions = {
  loadGame: defineAction({
    description:
      "Loads the saved xiangqi game (position, turn, move record, mode, difficulty and settings), or null when no game has been saved yet.",
    request: z.object({}),
    response: z.object({ state: z.string().nullable() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.gameState)
        .where(eq(schema.gameState.id, SAVE_ID))
        .limit(1);
      return { state: rows[0]?.stateJson ?? null };
    },
  }),

  saveGame: defineAction({
    description:
      "Saves the current xiangqi game state JSON so the position, move record, mode, difficulty and settings survive closing and reopening.",
    request: z.object({ state: z.string().min(2).max(512_000) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      // Reject anything that is not a JSON object before it lands in the DB.
      const parsed: unknown = JSON.parse(args.state);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("saveGame: state must be a JSON object");
      }
      const db = ctx.db<typeof schema>();
      await db
        .insert(schema.gameState)
        .values({ id: SAVE_ID, stateJson: args.state, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: schema.gameState.id,
          set: { stateJson: args.state, updatedAt: new Date() },
        });
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
