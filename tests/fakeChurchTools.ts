/** Ersatz für src/utils/ct.ts: die Custom-Data-API im Speicher, von allen Clients geteilt. */
interface Value {
  id: number;
  value: string;
}
interface Category {
  id: number;
  shorty: string;
  name: string;
  values: Value[];
}

export const KEY = 'boards';
export const isCtReady = () => true;

let nextId = 1;
export const server = {
  categories: [] as Category[],
  writes: [] as string[],
  /** Läuft vor jedem Schreibzugriff; ein Fehler darin lässt ihn scheitern. */
  beforeWrite: null as null | ((method: string, url: string, body?: { value?: string }) => void),
  reset() {
    this.categories = [];
    this.writes = [];
    this.beforeWrite = null;
  },
};

function find(url: string) {
  const [, categoryId, valueId] = url.match(/customdatacategories(?:\/(\d+))?(?:\/customdatavalues(?:\/(\d+))?)?$/) ?? [];
  const category = server.categories.find(c => c.id === Number(categoryId));
  if (categoryId && !category) throw new Error('404');
  const value = category?.values.find(v => v.id === Number(valueId));
  if (valueId && !value) throw new Error('404');
  return { category, value };
}

async function write(method: string, url: string, body?: { value?: string }) {
  await Promise.resolve();
  server.beforeWrite?.(method, url, body);
  server.writes.push(`${method} ${url}`);
}

export const churchtoolsClient = {
  async get(url: string): Promise<unknown> {
    await Promise.resolve();
    if (url === '/custommodules') return [{ id: 1, shorty: KEY }];
    const { category } = find(url);
    return structuredClone(category ? category.values : server.categories);
  },
  async post(url: string, body: { value?: string; shorty?: string; name?: string }): Promise<unknown> {
    await write('POST', url, body);
    const { category } = find(url);
    if (category) {
      const value = { id: nextId++, value: body.value! };
      category.values.push(value);
      return { ...value };
    }
    const created = { id: nextId++, shorty: body.shorty!, name: body.name!, values: [] };
    server.categories.push(created);
    return { ...created };
  },
  async put(url: string, body: { value?: string; name?: string }): Promise<void> {
    await write('PUT', url, body);
    const { category, value } = find(url);
    if (value) value.value = body.value!;
    else category!.name = body.name!;
  },
  async deleteApi(url: string): Promise<void> {
    await write('DELETE', url);
    const { category, value } = find(url);
    if (value) category!.values = category!.values.filter(v => v !== value);
    else server.categories = server.categories.filter(c => c !== category);
  },
};
