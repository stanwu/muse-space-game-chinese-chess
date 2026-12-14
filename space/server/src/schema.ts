import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Single-row save slot for the xiangqi game: board position, turn, undo
// stack, move record (Chinese notation), mode/difficulty and settings,
// serialized as JSON by the client.
export const gameState = sqliteTable("game_state", {
  id: integer("id").primaryKey(),
  stateJson: text("state_json").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
