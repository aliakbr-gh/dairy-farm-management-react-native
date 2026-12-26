import type { TokenSource } from '../../src/backup/drive';

let email: string | null = null;
export const connectGoogle = async () => (email = 'farm@example.com');
export const currentGoogleEmail = async () => email;
export const disconnectGoogle = async () => {
  email = null;
};
export const googleTokens: TokenSource = {
  getToken: async () => 'preview-token',
  invalidate: async () => undefined,
};

/** A pretend Drive that answers the same REST calls, so nothing leaves the page. */
export function installFakeDrive() {
  const files = new Map<string, { name: string; createdTime: string; content: string }>();
  const describe = (id: string) => {
    const { name, createdTime, content } = files.get(id)!;
    return { id, name, createdTime, size: String(content.length) };
  };
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = String(input);
    if (!url.startsWith('https://www.googleapis.com/')) {
      return real(input, init);
    }
    const id = new URL(url).pathname.split('/files/')[1] ?? new URL(url).searchParams.get('session');
    if (init?.method === 'POST') {
      const next = `file-${files.size + 1}`;
      files.set(next, { ...JSON.parse(init.body as string), createdTime: new Date().toISOString(), content: '' });
      return new Response('', { headers: { location: `https://www.googleapis.com/upload?session=${next}` } });
    }
    if (init?.method === 'PUT') {
      files.get(id!)!.content = init.body as string;
      return Response.json(describe(id!));
    }
    if (init?.method === 'DELETE') {
      files.delete(id!);
      return new Response(null, { status: 204 });
    }
    return id ? new Response(files.get(id)!.content) : Response.json({ files: [...files.keys()].map(describe) });
  };
}
