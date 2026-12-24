import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { extractText, getDocumentProxy, getMeta } from 'unpdf';
import type { PolicyPassage } from './policy-search.js';
import { splitPolicy } from './split-policy.js';

/** Every PDF in this folder is a policy. scripts/create-policy-pdfs.ts writes them. */
export const POLICY_DIR = join(import.meta.dirname, 'documents');

/** The passages of every PDF in the folder. Throws when there is nothing to search. */
export async function readPolicies(directory: string = POLICY_DIR): Promise<PolicyPassage[]> {
  const files = (await readdir(directory)).filter((file) => file.endsWith('.pdf')).sort();
  const passages = (await Promise.all(files.map((file) => readPolicy(directory, file)))).flat();
  if (passages.length === 0) {
    throw new Error(`No policy text found in ${directory}`);
  }
  return passages;
}

async function readPolicy(directory: string, file: string): Promise<PolicyPassage[]> {
  const pdf = await getDocumentProxy(new Uint8Array(await readFile(join(directory, file))));
  const { info } = await getMeta(pdf);
  const { text } = await extractText(pdf, { mergePages: false });
  const title: unknown = info.Title;
  return splitPolicy(typeof title === 'string' && title !== '' ? title : file, text);
}
