import { OFFICE_MAX_ROWS } from "./spreadsheet-formula";

/**
 * A worksheet keeps a sparse address map. Editing copies only the row bands
 * that changed. Full enumeration is reserved for the existing record API
 * (export, cloning, or structural edits) and retains property insertion order.
 */
interface Entry<Value> {
  readonly order: number;
  readonly value: Value;
}

const ROWS_PER_BAND = 32;

function rowBand(address: string) {
  let row = 0;
  let place = 1;
  for (let index = address.length - 1; index >= 0; index--) {
    const digit = address.charCodeAt(index) - 48;
    if (digit < 0 || digit > 9) break;
    row += digit * place;
    place *= 10;
  }
  return row >= 1 && row <= OFFICE_MAX_ROWS ? Math.floor((row - 1) / ROWS_PER_BAND) : 0;
}

export interface OfficeAddressReader<Value> {
  get(address: string): Value | undefined;
}

export class OfficeAddressSnapshot<Value> implements OfficeAddressReader<Value> {
  private materialized?: Readonly<Record<string, Value>>;

  constructor(
    private readonly bands: readonly (ReadonlyMap<string, Entry<Value>> | undefined)[] = [],
    private readonly nextOrder = 0,
  ) {}

  static from<Value>(flat: Readonly<Record<string, Value>>) {
    const edit = new OfficeAddressSnapshot<Value>().edit();
    for (const [address, value] of Object.entries(flat)) edit.set(address, value);
    const snapshot = edit.finish();
    snapshot.materialized = flat;
    return snapshot;
  }

  get(address: string) {
    return this.bands[rowBand(address)]?.get(address)?.value;
  }

  toRecord(): Readonly<Record<string, Value>> {
    if (!this.materialized) {
      const ordered = this.bands.flatMap(band => band ? Array.from(band) : []);
      ordered.sort((left, right) => left[1].order - right[1].order);
      this.materialized = Object.fromEntries(ordered.map(([address, entry]) => [address, entry.value]));
    }
    return this.materialized;
  }

  edit() {
    let latest: OfficeAddressSnapshot<Value> | undefined;
    let previousBands = this.bands;
    let bands: (ReadonlyMap<string, Entry<Value>> | undefined)[] | undefined;
    let nextOrder = this.nextOrder;
    const changed = new Map<number, Map<string, Entry<Value>>>();

    function writable(index: number) {
      let band = changed.get(index);
      if (!band) {
        bands ??= previousBands.slice();
        band = new Map(bands[index]);
        changed.set(index, band);
        bands[index] = band;
      }
      return band;
    }

    return {
      get(address: string) {
        return (bands ?? previousBands)[rowBand(address)]?.get(address)?.value;
      },
      set(address: string, value: Value) {
        const index = rowBand(address);
        const existing = (bands ?? previousBands)[index]?.get(address);
        if (existing && Object.is(existing.value, value)) return;
        writable(index).set(address, { order: existing?.order ?? nextOrder++, value });
      },
      delete(address: string) {
        const index = rowBand(address);
        if ((bands ?? previousBands)[index]?.has(address)) writable(index).delete(address);
      },
      finish: () => {
        if (bands) {
          latest = new OfficeAddressSnapshot(bands, nextOrder);
          previousBands = bands;
          bands = undefined;
          changed.clear();
        }
        return latest ?? this;
      },
    };
  }
}
