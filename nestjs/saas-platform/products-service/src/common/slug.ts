import { isUniqueViolation } from './db-errors.js';

// Keeps only a-z and 0-9, so a name with none of them (Bangla, for example)
// becomes "item".
export function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'item'
  );
}

// Saves with the first free slug for a name: "red-mug", then "red-mug-2",
// "red-mug-3"... If another request takes the same slug in between, the unique
// index refuses it and we pick again, a few times at most.
export async function saveWithSlug<T>(
  name: string,
  findTaken: (base: string) => Promise<{ slug: string }[]>,
  save: (slug: string) => Promise<T>,
): Promise<T> {
  const base = slugify(name);

  for (let attempt = 1; ; attempt++) {
    const taken = new Set((await findTaken(base)).map((row) => row.slug));

    let slug = base;
    for (let n = 2; taken.has(slug); n++) {
      slug = `${base}-${n}`;
    }

    try {
      return await save(slug);
    } catch (error) {
      if (!isUniqueViolation(error) || attempt === 3) throw error;
    }
  }
}
