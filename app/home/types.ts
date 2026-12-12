export type ChapterMode =
  | 'typing'
  | 'convert'
  | 'practice'
  | 'test'
  | 'steno'
  | 'office';

export type Chapter = {
  id: string;
  nav: string;
  eyebrow: string;
  title: string;
  body: string;
  image: string;
  alt: string;
  facts: ReadonlyArray<readonly [string, string]>;
  mode: ChapterMode;
};

export type Plan = {
  id: string;
  name: string;
  price: string;
  term: string;
  note: string;
  featured?: boolean;
};
