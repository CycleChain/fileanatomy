// The files inside any archive the site knows: 7-Zip from its header, unpacked when it is encoded, RAR from its file headers,
// ISO 9660 and UDF from their directory records, MSI from its compound file directory, a Minecraft region from its location table, XZ and LZMA after unpacking them, a Flash movie from its tags, the rest from listing.ts.
import { arEntries } from '../formats/ar';
import { debEntries } from '../formats/deb';
import { isoEntries } from '../formats/iso';
import { fatEntries } from '../formats/macho';
import { lzmaEntries } from '../formats/lzma';
import { mcaEntries } from '../formats/mca';
import { msiEntries } from '../formats/msi';
import { rarEntries } from '../formats/rar';
import { sevenZipEntries } from '../formats/sevenzip';
import { swfEntries } from '../formats/swf';
import { udfEntries } from '../formats/udf';
import { xzEntries } from '../formats/xz';
import { listing } from './listing';
import type { ArchiveEntry } from './listing';

/** The archive's entries, or null for formats that are not archives. */
export function archiveEntries(fmt: string, b: Uint8Array): ArchiveEntry[] | null {
  if (fmt === 'Debian package') return debEntries(b);
  if (fmt === 'ar archive') return arEntries(b);
  if (fmt === 'Mach-O') return fatEntries(b) ?? listing(fmt, b);
  if (fmt === '7-Zip') return sevenZipEntries(b);
  if (fmt === 'RAR') return rarEntries(b);
  if (fmt === 'ISO 9660') return isoEntries(b);
  if (fmt === 'UDF') return udfEntries(b);
  if (fmt === 'MSI') return msiEntries(b);
  if (fmt === 'Minecraft region') return mcaEntries(b);
  if (fmt === 'XZ') return xzEntries(b);
  if (fmt === 'LZMA') return lzmaEntries(b);
  if (fmt === 'SWF') return swfEntries(b);
  return listing(fmt, b);
}
