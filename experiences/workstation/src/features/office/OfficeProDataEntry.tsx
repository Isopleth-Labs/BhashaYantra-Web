import { useId, useRef, type KeyboardEvent } from "react";

import {
  classifyDataEntryField, dataEntryFieldId, type DataEntryLesson,
} from "@/domain/office/office-academy";

export interface OfficeDataEntryState {
  readonly rows: readonly (readonly string[])[];
  readonly incorrectObserved: readonly string[];
  readonly correctedFields: readonly string[];
}

export function OfficeProDataEntry({
  lesson, state, onChange,
}: {
  readonly lesson: DataEntryLesson;
  readonly state: OfficeDataEntryState;
  readonly onChange: (state: OfficeDataEntryState) => void;
}) {
  const id = useId();
  const inputs = useRef<Map<string, HTMLInputElement | HTMLSelectElement>>(new Map());
  function update(row: number, column: number, value: string) {
    const rows = state.rows.slice();
    const record = rows[row].slice();
    record[column] = value;
    rows[row] = record;
    onChange({ ...state, rows });
  }
  function confirm(row: number, col: number) {
    const field = dataEntryFieldId(row, col);
    const status = classifyDataEntryField(lesson.columns[col], lesson.rows[row][col], state.rows[row][col]);
    if (status === "correct" && state.incorrectObserved.includes(field) && !state.correctedFields.includes(field)) {
      onChange({ ...state, correctedFields: [...state.correctedFields, field] });
    } else if ((status === "incorrect" || status === "precision") && !state.incorrectObserved.includes(field)) {
      onChange({ ...state, incorrectObserved: [...state.incorrectObserved, field] });
    }
  }
  function forward(event: KeyboardEvent<HTMLInputElement>, row: number, col: number) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    const lastColumn = col >= lesson.columns.length - 1;
    inputs.current.get(dataEntryFieldId(row + Number(lastColumn), lastColumn ? 0 : col + 1))?.focus();
  }
  return <section className="office-data-entry" aria-label="Data entry workbench">
    {lesson.sourceDocument ? <article className="office-entry-document" aria-labelledby={id + "-reference"}>
      <h2 id={id + "-reference"}>{lesson.sourceDocument.title}</h2>
      {lesson.sourceDocument.text.split("\n").map((line, index) => <p key={index}>{line}</p>)}
    </article> : <div>
      <h2 id={id + "-reference"}>Source records</h2>
      <div className="office-data-table" role="region" aria-labelledby={id + "-reference"} tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Record</th>{lesson.columns.map(column => <th scope="col" key={column.id}>{column.label}</th>)}</tr></thead>
          <tbody>{(lesson.sourceRows ?? lesson.rows).map((row, rowIndex) => <tr key={rowIndex}><th scope="row">{rowIndex + 1}</th>
            {row.map((cell, col) => <td key={lesson.columns[col].id}>{cell || <span aria-label="Blank field">—</span>}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </div>}
    <div>
      <h2 id={id + "-form"}>Your entries</h2>
      <div className="office-data-table" role="region" aria-labelledby={id + "-form"} tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Record</th>{lesson.columns.map(column => <th scope="col" key={column.id}>{column.label}</th>)}</tr></thead>
          <tbody>{state.rows.map((record, row) => <tr key={row}><th scope="row">{row + 1}</th>
            {record.map((value, col) => {
              const column = lesson.columns[col];
              const field = dataEntryFieldId(row, col);
              const props = {
                "aria-label": "Record " + (row + 1) + ", " + column.label,
                value,
                onBlur: () => confirm(row, col),
                ref: (element: HTMLInputElement | HTMLSelectElement | null) => {
                  if (element) inputs.current.set(field, element);
                  else inputs.current.delete(field);
                },
              };
              return <td key={column.id}>{column.kind === "choice" ? <select {...props} onChange={event => update(row, col, event.target.value)}>
                <option value="">Choose</option>{column.choices?.map(choice => <option key={choice}>{choice}</option>)}
              </select> : <input {...props} type="text" autoComplete="off" spellCheck={false} maxLength={240}
                inputMode={column.kind === "number" ? "decimal" : undefined} onChange={event => update(row, col, event.target.value)}
                onKeyDown={event => forward(event, row, col)} />}</td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>
    </div>
  </section>;
}
