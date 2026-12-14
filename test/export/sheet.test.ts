import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { exportSheets, sheetAge } from "../../src/export/sheet.ts";
import { fictionalBank } from "./fixtures.ts";

/** The rows of a sheet as objects by column name, after the header and the empty row. */
function rowsOf(csv: string): Record<string, string>[] {
  const lines = csv.trimEnd().split("\n");
  const at = lines.findIndex((l) => l.startsWith("Скан,"));
  const names = (lines[at] ?? "").split(",");
  return lines.slice(at + 1).map((line) => {
    const cells = line.split(",");
    return Object.fromEntries(names.map((n, i) => [n, cells[i] ?? ""]));
  });
}

describe("export sheet", () => {
  it("writes the header of the source and a record row with its persons", () => {
    const db = fictionalBank();
    const { sheets, records } = exportSheets(db);
    expect(records).toBe(1);
    const csv = sheets.get(1) ?? "";
    expect(csv.split("\n").slice(0, 3)).toEqual([
      "Тип,Книга",
      "Репозиторій,Вигадане архівне сховище",
      "Сигнатура справи,1-1-1",
    ]);
    const rows = rowsOf(csv);
    expect(rows[0]).toMatchObject({
      Скан: "n_1",
      Запис: "14",
      Подія: "Хрещення",
      Дата: "1862-03-04",
      "Дата акту": "1862-03-05",
      Місце: "Хворостів",
      Примітка: "cause: пропасниця",
      Текст: "Родилась Марія дочь Івана Ковальчука",
    });
    const roles = rows.slice(1).map((r) => [r["Ім'я"], r.Роль, r.Відносно, r.Особа]);
    expect(roles).toEqual([
      ["Марія", "Основна", "", "п1"],
      ["Іван", "Батько", "п1", "п2"],
      ["Ганна", "Хресний батько чи мати", "п1", "п3"],
      ["Ганна", "Чоловік чи дружина", "п2", "п3"],
      ["Гнат", "Хресний батько чи мати", "п1", "п4"],
      ["Гнат", "Родич", "п2", "п4"],
      ["Параска", "Акушерка", "п1", "п5"],
    ]);
    const ivan = rows.find((r) => r["Ім'я"] === "Іван");
    expect(ivan).toMatchObject({
      Дата: "30р",
      Примітка: "occupation: коваль-ремісник",
      Сумнів: "прізвище: Ковальчук? (Ковальчик) — нечітко",
    });
    expect(rows.find((r) => r.Роль === "Родич")?.Примітка).toBe("relation: двоюрідний брат");
  });

  it("refuses a bank of another version", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("pragma user_version = 18");
    expect(() => exportSheets(db)).toThrow(/version 18/u);
  });

  it("writes the ages of a bank as ages of the sheet", () => {
    expect(sheetAge("37")).toBe("37р");
    expect(sheetAge("1/2")).toBe("6м");
    expect(sheetAge("1/4")).toBe("3м");
    expect(sheetAge("2/52")).toBe("2т");
    expect(sheetAge("4д")).toBe("4д");
    expect(sheetAge("1 г. 3 м.")).toBe("15м");
    expect(sheetAge("5 1/2 м.")).toBeNull();
  });
});
