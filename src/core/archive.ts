// The files inside any archive the site knows: 7-Zip from its plain header, RAR from its file headers,
// ISO 9660 from its directory records, MSI from its compound file directory, the rest from listing.ts.
import { debEntries } from '../formats/deb';
import { isoEntries } from '../formats/iso';
import { msiEntries } from '../formats/msi';
import { rarEntries } from '../formats/rar';
import { sevenZipEntries } from '../formats/sevenzip';
import { listing } from './listing';
import type { ArchiveEntry } from './listing';

/** The archive's entries, or null for formats that are not archives. */
export function archiveEntries(fmt: string, b: Uint8Array): ArchiveEntry[] | null {
  if (fmt === 'Debian package') return debEntries(b);
  if (fmt === '7-Zip') return sevenZipEntries(b);
  if (fmt === 'RAR') return rarEntries(b);
  if (fmt === 'ISO 9660') return isoEntries(b);
  if (fmt === 'MSI') return msiEntries(b);
  return listing(fmt, b);
}
