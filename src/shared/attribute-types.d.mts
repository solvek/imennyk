/**
 * Attribute types are constants in code (ddb-model.md, «Типи атрибутів»).
 * `attribute.type` stores the fixed id. Ids never change and are never reused.
 */
export type AttributeFormat = "text" | "markdown";
export interface AttributeTypeDef {
  readonly id: number;
  readonly code: string;
  readonly label: {
    readonly uk: string;
    readonly en: string;
  };
  readonly format: AttributeFormat;
}
/** Fixed ids 1–21; do not renumber. */
export declare const ATTRIBUTE_TYPES: readonly [
  {
    readonly id: 1;
    readonly code: "religion";
    readonly label: {
      readonly uk: "Віросповідання";
      readonly en: "Religion";
    };
    readonly format: "text";
  },
  {
    readonly id: 2;
    readonly code: "status";
    readonly label: {
      readonly uk: "Стан";
      readonly en: "Status";
    };
    readonly format: "text";
  },
  {
    readonly id: 3;
    readonly code: "occupation";
    readonly label: {
      readonly uk: "Заняття";
      readonly en: "Occupation";
    };
    readonly format: "text";
  },
  {
    readonly id: 4;
    readonly code: "cause";
    readonly label: {
      readonly uk: "Причина смерті";
      readonly en: "Cause of death";
    };
    readonly format: "markdown";
  },
  {
    readonly id: 5;
    readonly code: "author";
    readonly label: {
      readonly uk: "Автор";
      readonly en: "Author";
    };
    readonly format: "markdown";
  },
  {
    readonly id: 6;
    readonly code: "pubinfo";
    readonly label: {
      readonly uk: "Вихідні дані";
      readonly en: "Publication info";
    };
    readonly format: "markdown";
  },
  {
    readonly id: 7;
    readonly code: "address";
    readonly label: {
      readonly uk: "Адреса";
      readonly en: "Address";
    };
    readonly format: "markdown";
  },
  {
    readonly id: 8;
    readonly code: "note";
    readonly label: {
      readonly uk: "Нотатка";
      readonly en: "Note";
    };
    readonly format: "markdown";
  },
  {
    readonly id: 9;
    readonly code: "url";
    readonly label: {
      readonly uk: "Посилання";
      readonly en: "URL";
    };
    readonly format: "text";
  },
  {
    readonly id: 10;
    readonly code: "parts";
    readonly label: {
      readonly uk: "Частини";
      readonly en: "Parts";
    };
    readonly format: "text";
  },
  {
    readonly id: 11;
    readonly code: "scan";
    readonly label: {
      readonly uk: "Скан";
      readonly en: "Scan";
    };
    readonly format: "text";
  },
  {
    readonly id: 12;
    readonly code: "research";
    readonly label: {
      readonly uk: "Дослідження";
      readonly en: "Research";
    };
    readonly format: "markdown";
  },
  {
    readonly id: 13;
    readonly code: "yaml";
    readonly label: {
      readonly uk: "YAML";
      readonly en: "YAML";
    };
    readonly format: "text";
  },
  {
    readonly id: 14;
    readonly code: "nationality";
    readonly label: {
      readonly uk: "Національність";
      readonly en: "Nationality";
    };
    readonly format: "text";
  },
  {
    readonly id: 15;
    readonly code: "nick";
    readonly label: {
      readonly uk: "Прізвисько";
      readonly en: "Nickname";
    };
    readonly format: "text";
  },
  {
    readonly id: 16;
    readonly code: "y_haplogroup";
    readonly label: {
      readonly uk: "Y-гаплогрупа";
      readonly en: "Y haplogroup";
    };
    readonly format: "text";
  },
  {
    readonly id: 17;
    readonly code: "index";
    readonly label: {
      readonly uk: "Індекс";
      readonly en: "Index";
    };
    readonly format: "text";
  },
  {
    readonly id: 18;
    readonly code: "marital";
    readonly label: {
      readonly uk: "Сімейний стан";
      readonly en: "Marital status";
    };
    readonly format: "text";
  },
  {
    readonly id: 19;
    readonly code: "serial";
    readonly label: {
      readonly uk: "Порядковий номер";
      readonly en: "Serial number";
    };
    readonly format: "text";
  },
  {
    readonly id: 20;
    readonly code: "ext_id";
    readonly label: {
      readonly uk: "Зовнішній ідентифікатор";
      readonly en: "External ID";
    };
    readonly format: "text";
  },
  {
    readonly id: 21;
    readonly code: "origin";
    readonly label: {
      readonly uk: "Звідки взято";
      readonly en: "Origin";
    };
    readonly format: "markdown";
  },
];
export type AttributeCode = (typeof ATTRIBUTE_TYPES)[number]["code"];
/** Id of each type by code. */
export declare const ATTR: Record<AttributeCode, number>;
/** The type with this id, or undefined when the id is not in the vocabulary. */
export declare function attributeTypeById(id: number): (typeof ATTRIBUTE_TYPES)[number] | undefined;
/** The type with this code, or undefined when the code is not in the vocabulary. */
export declare function attributeTypeByCode(
  code: string,
): (typeof ATTRIBUTE_TYPES)[number] | undefined;
/** The fixed id of `code`. Throws when the code is not in the vocabulary. */
export declare function attributeTypeId(code: string): number;
/**
 * Ids of the given codes. Throws if any code is unknown — same contract as the former
 * `attributeTypeIds` that read the table `attribute_type` of the database.
 */
export declare function attributeTypeIds(codes: Iterable<string>): Map<string, number>;
/** The id of `code` from a map made by `attributeTypeIds`. */
export declare function typeId(ids: ReadonlyMap<string, number>, code: string): number;
