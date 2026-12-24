// PE toolchain, packer, .NET, signature and debug findings. Every rule here is written from public format documentation
// (the PE/COFF specification, ECMA-335, RFC 5652, Authenticode) and public write-ups of the undocumented Rich header.
import { by, hx } from '../core/bytes';
import type { Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq } from '../core/model';
import type { Bit, Builder } from '../core/model';
import { x509CertAt } from './x509';

/** Shannon entropy of b[a, z) in bits per byte (0 to 8). */
export function entropy(b: Uint8Array, a: number, z: number) {
  const n = z - a;
  if (n <= 0) return 0;
  const c = new Uint32Array(256);
  for (let i = a; i < z; i++) c[b[i]!]!++;
  let h = 0;
  for (const x of c) if (x) h -= (x / n) * Math.log2(x / n);
  return h;
}

const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
/** MD5 (RFC 1321) of a Latin-1 / ASCII string, lowercase hex. */
export function md5(s: string) {
  const n = s.length;
  const words = new Uint32Array((((n + 8) >>> 6) + 1) * 16);
  for (let i = 0; i < n; i++) words[i >> 2]! |= (s.charCodeAt(i) & 255) << ((i % 4) * 8);
  words[n >> 2]! |= 0x80 << ((n % 4) * 8);
  words[words.length - 2] = (n * 8) >>> 0;
  words[words.length - 1] = Math.floor(n / 0x20000000);
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let o = 0; o < words.length; o += 16) {
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i++) {
      const r = i >> 4;
      const f = r === 0 ? (b & c) | (~b & d) : r === 1 ? (d & b) | (~d & c) : r === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const g = r === 0 ? i : r === 1 ? (5 * i + 1) & 15 : r === 2 ? (3 * i + 5) & 15 : (7 * i) & 15;
      const x = (a + f + K[i]! + words[o + g]!) | 0;
      const sh = S[r * 4 + (i & 3)]!;
      [a, d, c] = [d, c, b];
      b = (b + ((x << sh) | (x >>> (32 - sh)))) | 0;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }
  return [a0, b0, c0, d0].map((x) => Array.from({ length: 4 }, (_, i) => ((x >>> (8 * i)) & 255).toString(16).padStart(2, '0')).join('')).join('');
}

/** Import hash: md5 of "dll.function" pairs in import order, lowercased, .dll/.ocx/.sys stripped. Pass ordinal imports through ordName first. */
export const imphash = (list: [string, string][]) => md5(list.map(([dll, fn]) => dll.toLowerCase().replace(/\.(dll|ocx|sys)$/, '') + '.' + fn.toLowerCase()).join(','));

/**
 * Ordinal-to-name tables for the DLLs most often imported by ordinal, as pefile's ordlookup module holds them
 * (pefile, Copyright (c) 2004-2024 Ero Carrera, MIT License: https://github.com/erocarrera/pefile/blob/master/LICENSE);
 * pefile's get_imphash, and so VirusTotal's imphash, uses them. Runs of consecutive ordinals: [first ordinal, names].
 */
const ORD_RUNS: Record<string, [number, string][]> = {
  'ws2_32.dll': [
    [1, 'accept bind closesocket connect getpeername getsockname getsockopt htonl htons ioctlsocket inet_addr inet_ntoa listen ntohl ntohs recv'],
    [17, 'recvfrom select send sendto setsockopt shutdown socket WSApSetPostRoutine FreeAddrInfoEx FreeAddrInfoExW FreeAddrInfoW GetAddrInfoExA'],
    [29, 'GetAddrInfoExCancel GetAddrInfoExOverlappedResult GetAddrInfoExW GetAddrInfoW GetHostNameW GetNameInfoW InetNtopW InetPtonW'],
    [37, 'ProcessSocketNotifications SetAddrInfoExA SetAddrInfoExW WPUCompleteOverlappedRequest WPUGetProviderPathEx WSAAccept WSAAddressToStringA'],
    [44, 'WSAAddressToStringW WSAAdvertiseProvider WSACloseEvent WSAConnect WSAConnectByList WSAConnectByNameA WSAConnectByNameW gethostbyaddr'],
    [52, 'gethostbyname getprotobyname getprotobynumber getservbyname getservbyport gethostname WSACreateEvent WSADuplicateSocketA WSADuplicateSocketW'],
    [61, 'WSAEnumNameSpaceProvidersA WSAEnumNameSpaceProvidersExA WSAEnumNameSpaceProvidersExW WSAEnumNameSpaceProvidersW WSAEnumNetworkEvents'],
    [66, 'WSAEnumProtocolsA WSAEnumProtocolsW WSAEventSelect WSAGetOverlappedResult WSAGetQOSByName WSAGetServiceClassInfoA WSAGetServiceClassInfoW'],
    [73, 'WSAGetServiceClassNameByClassIdA WSAGetServiceClassNameByClassIdW WSAHtonl WSAHtons WSAInstallServiceClassA WSAInstallServiceClassW WSAIoctl'],
    [80, 'WSAJoinLeaf WSALookupServiceBeginA WSALookupServiceBeginW WSALookupServiceEnd WSALookupServiceNextA WSALookupServiceNextW WSANSPIoctl'],
    [87, 'WSANtohl WSANtohs WSAPoll WSAProviderCompleteAsyncCall WSAProviderConfigChange WSARecv WSARecvDisconnect WSARecvFrom WSARemoveServiceClass'],
    [96, 'WSAResetEvent WSASend WSASendDisconnect WSASendMsg WSASendTo WSAAsyncSelect WSAAsyncGetHostByAddr WSAAsyncGetHostByName'],
    [104, 'WSAAsyncGetProtoByNumber WSAAsyncGetProtoByName WSAAsyncGetServByPort WSAAsyncGetServByName WSACancelAsyncRequest WSASetBlockingHook'],
    [110, 'WSAUnhookBlockingHook WSAGetLastError WSASetLastError WSACancelBlockingCall WSAIsBlocking WSAStartup WSACleanup WSASetEvent WSASetServiceA'],
    [119, 'WSASetServiceW WSASocketA WSASocketW WSAStringToAddressA WSAStringToAddressW WSAUnadvertiseProvider WSAWaitForMultipleEvents'],
    [126, 'WSCDeinstallProvider WSCDeinstallProvider32 WSCDeinstallProviderEx WSCEnableNSProvider WSCEnableNSProvider32 WSCEnumNameSpaceProviders32'],
    [132, 'WSCEnumNameSpaceProvidersEx32 WSCEnumProtocols WSCEnumProtocols32 WSCEnumProtocolsEx WSCGetApplicationCategory WSCGetApplicationCategoryEx'],
    [138, 'WSCGetProviderInfo WSCGetProviderInfo32 WSCGetProviderPath WSCGetProviderPath32 WSCInstallNameSpace WSCInstallNameSpace32'],
    [144, 'WSCInstallNameSpaceEx WSCInstallNameSpaceEx2 WSCInstallNameSpaceEx32 WSCInstallProvider WSCInstallProvider64_32'],
    [149, 'WSCInstallProviderAndChains64_32 WSCInstallProviderEx __WSAFDIsSet WSCSetApplicationCategory WSCSetApplicationCategoryEx WSCSetProviderInfo'],
    [155, 'WSCSetProviderInfo32 WSCUnInstallNameSpace WSCUnInstallNameSpace32 WSCUnInstallNameSpaceEx2 WSCUpdateProvider WSCUpdateProvider32'],
    [161, 'WSCUpdateProviderEx WSCWriteNameSpaceOrder WSCWriteNameSpaceOrder32 WSCWriteProviderOrder WSCWriteProviderOrder32 WSCWriteProviderOrderEx'],
    [167, 'WahCloseApcHelper WahCloseHandleHelper WahCloseNotificationHandleHelper WahCloseSocketHandle WahCloseThread WahCompleteRequest'],
    [173, 'WahCreateHandleContextTable WahCreateNotificationHandle WahCreateSocketHandle WahDestroyHandleContextTable WahDisableNonIFSHandleSupport'],
    [178, 'WahEnableNonIFSHandleSupport WahEnumerateHandleContexts WahInsertHandleContext WahNotifyAllProcesses WahOpenApcHelper WahOpenCurrentThread'],
    [184, 'WahOpenHandleHelper WahOpenNotificationHandleHelper WahQueueUserApc WahReferenceContextByHandle WahRemoveHandleContext'],
    [189, 'WahWaitForNotification WahWriteLSPEvent freeaddrinfo getaddrinfo getnameinfo inet_ntop inet_pton'],
    [500, 'WEP'],
  ],
  'wsock32.dll': [
    [1, 'accept bind closesocket connect getpeername getsockname getsockopt htonl htons inet_addr inet_ntoa ioctlsocket listen ntohl ntohs recv'],
    [17, 'recvfrom select send sendto setsockopt shutdown socket MigrateWinsockConfiguration'],
    [51, 'gethostbyaddr gethostbyname getprotobyname getprotobynumber getservbyname getservbyport gethostname'],
    [101, 'WSAAsyncSelect WSAAsyncGetHostByAddr WSAAsyncGetHostByName WSAAsyncGetProtoByNumber WSAAsyncGetProtoByName WSAAsyncGetServByPort'],
    [107, 'WSAAsyncGetServByName WSACancelAsyncRequest WSASetBlockingHook WSAUnhookBlockingHook WSAGetLastError WSASetLastError WSACancelBlockingCall'],
    [114, 'WSAIsBlocking WSAStartup WSACleanup'],
    [151, '__WSAFDIsSet'],
    [500, 'WEP'],
    [1000, 'WSApSetPostRoutine'],
    [1100, 'inet_network getnetbyname rcmd rexec rresvport sethostname dn_expand WSARecvEx s_perror GetAddressByNameA GetAddressByNameW EnumProtocolsA'],
    [1112, 'EnumProtocolsW GetTypeByNameA GetTypeByNameW GetNameByTypeA GetNameByTypeW SetServiceA SetServiceW GetServiceA GetServiceW'],
    [1130, 'NPLoadNameSpaces'],
    [1140, 'TransmitFile AcceptEx GetAcceptExSockaddrs'],
  ],
  'oleaut32.dll': [
    [2, 'SysAllocString SysReAllocString SysAllocStringLen SysReAllocStringLen SysFreeString SysStringLen VariantInit VariantClear VariantCopy'],
    [11, 'VariantCopyInd VariantChangeType VariantTimeToDosDateTime DosDateTimeToVariantTime SafeArrayCreate SafeArrayDestroy SafeArrayGetDim'],
    [18, 'SafeArrayGetElemsize SafeArrayGetUBound SafeArrayGetLBound SafeArrayLock SafeArrayUnlock SafeArrayAccessData SafeArrayUnaccessData'],
    [25, 'SafeArrayGetElement SafeArrayPutElement SafeArrayCopy DispGetParam DispGetIDsOfNames DispInvoke CreateDispTypeInfo CreateStdDispatch'],
    [33, 'RegisterActiveObject RevokeActiveObject GetActiveObject SafeArrayAllocDescriptor SafeArrayAllocData SafeArrayDestroyDescriptor'],
    [39, 'SafeArrayDestroyData SafeArrayRedim SafeArrayAllocDescriptorEx SafeArrayCreateEx SafeArrayCreateVectorEx SafeArraySetRecordInfo'],
    [45, 'SafeArrayGetRecordInfo VarParseNumFromStr VarNumFromParseNum VarI2FromUI1 VarI2FromI4 VarI2FromR4 VarI2FromR8 VarI2FromCy VarI2FromDate'],
    [54, 'VarI2FromStr VarI2FromDisp VarI2FromBool SafeArraySetIID VarI4FromUI1 VarI4FromI2 VarI4FromR4 VarI4FromR8 VarI4FromCy VarI4FromDate'],
    [64, 'VarI4FromStr VarI4FromDisp VarI4FromBool SafeArrayGetIID VarR4FromUI1 VarR4FromI2 VarR4FromI4 VarR4FromR8 VarR4FromCy VarR4FromDate'],
    [74, 'VarR4FromStr VarR4FromDisp VarR4FromBool SafeArrayGetVartype VarR8FromUI1 VarR8FromI2 VarR8FromI4 VarR8FromR4 VarR8FromCy VarR8FromDate'],
    [84, 'VarR8FromStr VarR8FromDisp VarR8FromBool VarFormat VarDateFromUI1 VarDateFromI2 VarDateFromI4 VarDateFromR4 VarDateFromR8 VarDateFromCy'],
    [94, 'VarDateFromStr VarDateFromDisp VarDateFromBool VarFormatDateTime VarCyFromUI1 VarCyFromI2 VarCyFromI4 VarCyFromR4 VarCyFromR8 VarCyFromDate'],
    [104, 'VarCyFromStr VarCyFromDisp VarCyFromBool VarFormatNumber VarBstrFromUI1 VarBstrFromI2 VarBstrFromI4 VarBstrFromR4 VarBstrFromR8'],
    [113, 'VarBstrFromCy VarBstrFromDate VarBstrFromDisp VarBstrFromBool VarFormatPercent VarBoolFromUI1 VarBoolFromI2 VarBoolFromI4 VarBoolFromR4'],
    [122, 'VarBoolFromR8 VarBoolFromDate VarBoolFromCy VarBoolFromStr VarBoolFromDisp VarFormatCurrency VarWeekdayName VarMonthName VarUI1FromI2'],
    [131, 'VarUI1FromI4 VarUI1FromR4 VarUI1FromR8 VarUI1FromCy VarUI1FromDate VarUI1FromStr VarUI1FromDisp VarUI1FromBool VarFormatFromTokens'],
    [140, 'VarTokenizeFormatString VarAdd VarAnd VarDiv BSTR_UserFree64 BSTR_UserMarshal64 DispCallFunc VariantChangeTypeEx SafeArrayPtrOfIndex'],
    [149, 'SysStringByteLen SysAllocStringByteLen BSTR_UserSize64 VarEqv VarIdiv VarImp VarMod VarMul VarOr VarPow VarSub CreateTypeLib LoadTypeLib'],
    [162, 'LoadRegTypeLib RegisterTypeLib QueryPathOfRegTypeLib LHashValOfNameSys LHashValOfNameSysA VarXor VarAbs VarFix OaBuildVersion ClearCustData'],
    [172, 'VarInt VarNeg VarNot VarRound VarCmp VarDecAdd VarDecDiv VarDecMul CreateTypeLib2 VarDecSub VarDecAbs LoadTypeLibEx SystemTimeToVariantTime'],
    [185, 'VariantTimeToSystemTime UnRegisterTypeLib VarDecFix VarDecInt VarDecNeg VarDecFromUI1 VarDecFromI2 VarDecFromI4 VarDecFromR4 VarDecFromR8'],
    [195, 'VarDecFromDate VarDecFromCy VarDecFromStr VarDecFromDisp VarDecFromBool GetErrorInfo SetErrorInfo CreateErrorInfo VarDecRound VarDecCmp'],
    [205, 'VarI2FromI1 VarI2FromUI2 VarI2FromUI4 VarI2FromDec VarI4FromI1 VarI4FromUI2 VarI4FromUI4 VarI4FromDec VarR4FromI1 VarR4FromUI2 VarR4FromUI4'],
    [216, 'VarR4FromDec VarR8FromI1 VarR8FromUI2 VarR8FromUI4 VarR8FromDec VarDateFromI1 VarDateFromUI2 VarDateFromUI4 VarDateFromDec VarCyFromI1'],
    [226, 'VarCyFromUI2 VarCyFromUI4 VarCyFromDec VarBstrFromI1 VarBstrFromUI2 VarBstrFromUI4 VarBstrFromDec VarBoolFromI1 VarBoolFromUI2'],
    [235, 'VarBoolFromUI4 VarBoolFromDec VarUI1FromI1 VarUI1FromUI2 VarUI1FromUI4 VarUI1FromDec VarDecFromI1 VarDecFromUI2 VarDecFromUI4 VarI1FromUI1'],
    [245, 'VarI1FromI2 VarI1FromI4 VarI1FromR4 VarI1FromR8 VarI1FromDate VarI1FromCy VarI1FromStr VarI1FromDisp VarI1FromBool VarI1FromUI2 VarI1FromUI4'],
    [256, 'VarI1FromDec VarUI2FromUI1 VarUI2FromI2 VarUI2FromI4 VarUI2FromR4 VarUI2FromR8 VarUI2FromDate VarUI2FromCy VarUI2FromStr VarUI2FromDisp'],
    [266, 'VarUI2FromBool VarUI2FromI1 VarUI2FromUI4 VarUI2FromDec VarUI4FromUI1 VarUI4FromI2 VarUI4FromI4 VarUI4FromR4 VarUI4FromR8 VarUI4FromDate'],
    [276, 'VarUI4FromCy VarUI4FromStr VarUI4FromDisp VarUI4FromBool VarUI4FromI1 VarUI4FromUI2 VarUI4FromDec BSTR_UserSize BSTR_UserMarshal'],
    [285, 'BSTR_UserUnmarshal BSTR_UserFree VARIANT_UserSize VARIANT_UserMarshal VARIANT_UserUnmarshal VARIANT_UserFree LPSAFEARRAY_UserSize'],
    [292, 'LPSAFEARRAY_UserMarshal LPSAFEARRAY_UserUnmarshal LPSAFEARRAY_UserFree LPSAFEARRAY_Size LPSAFEARRAY_Marshal LPSAFEARRAY_Unmarshal'],
    [298, 'VarDecCmpR8 VarCyAdd BSTR_UserUnmarshal64 DllCanUnloadNow DllGetClassObject VarCyMul VarCyMulI4 VarCySub VarCyAbs VarCyFix VarCyInt VarCyNeg'],
    [310, 'VarCyRound VarCyCmp VarCyCmpR8 VarBstrCat VarBstrCmp VarR8Pow VarR4CmpR8 VarR8Round VarCat VarDateFromUdateEx DllRegisterServer'],
    [321, 'DllUnregisterServer GetRecordInfoFromGuids GetRecordInfoFromTypeInfo LPSAFEARRAY_UserFree64 SetVarConversionLocaleSetting'],
    [326, 'GetVarConversionLocaleSetting SetOaNoCache LPSAFEARRAY_UserMarshal64 VarCyMulI8 VarDateFromUdate VarUdateFromDate GetAltMonthNames'],
    [333, 'VarI8FromUI1 VarI8FromI2 VarI8FromR4 VarI8FromR8 VarI8FromCy VarI8FromDate VarI8FromStr VarI8FromDisp VarI8FromBool VarI8FromI1 VarI8FromUI2'],
    [344, 'VarI8FromUI4 VarI8FromDec VarI2FromI8 VarI2FromUI8 VarI4FromI8 VarI4FromUI8 LPSAFEARRAY_UserSize64 LPSAFEARRAY_UserUnmarshal64'],
    [352, 'OACreateTypeLib2 SafeArrayAddRef SafeArrayReleaseData SafeArrayReleaseDescriptor SysAddRefString SysReleaseString VARIANT_UserFree64'],
    [359, 'VARIANT_UserMarshal64 VarR4FromI8 VarR4FromUI8 VarR8FromI8 VarR8FromUI8 VarDateFromI8 VarDateFromUI8 VarCyFromI8 VarCyFromUI8 VarBstrFromI8'],
    [369, 'VarBstrFromUI8 VarBoolFromI8 VarBoolFromUI8 VarUI1FromI8 VarUI1FromUI8 VarDecFromI8 VarDecFromUI8 VarI1FromI8 VarI1FromUI8 VarUI2FromI8'],
    [379, 'VarUI2FromUI8 VARIANT_UserSize64 VARIANT_UserUnmarshal64'],
    [401, 'OleLoadPictureEx OleLoadPictureFileEx'],
    [411, 'SafeArrayCreateVector SafeArrayCopyData VectorFromBstr BstrFromVector OleIconToCursor OleCreatePropertyFrameIndirect OleCreatePropertyFrame'],
    [418, 'OleLoadPicture OleCreatePictureIndirect OleCreateFontIndirect OleTranslateColor OleLoadPictureFile OleSavePictureFile OleLoadPicturePath'],
    [425, 'VarUI4FromI8 VarUI4FromUI8 VarI8FromUI8 VarUI8FromI8 VarUI8FromUI1 VarUI8FromI2 VarUI8FromR4 VarUI8FromR8 VarUI8FromCy VarUI8FromDate'],
    [435, 'VarUI8FromStr VarUI8FromDisp VarUI8FromBool VarUI8FromI1 VarUI8FromUI2 VarUI8FromUI4 VarUI8FromDec RegisterTypeLibForUser'],
    [443, 'UnRegisterTypeLibForUser OaEnablePerUserTLibRegistration HWND_UserFree HWND_UserMarshal HWND_UserSize HWND_UserUnmarshal HWND_UserFree64'],
    [450, 'HWND_UserMarshal64 HWND_UserSize64 HWND_UserUnmarshal64'],
    [500, 'OACleanup'],
  ],
};
const ORD_NAMES = new Map(
  Object.entries(ORD_RUNS).map(([dll, runs]) => [dll, new Map(runs.flatMap(([o, names]) => names.split(' ').map((n, i): [number, string] => [o + i, n])))]),
);
/** The imphash name of an import by ordinal: the function name for ws2_32/wsock32/oleaut32 (full DLL name, any case), else ord<N>, as pefile's ordLookup. */
export const ordName = (dll: string, ord: number) => ORD_NAMES.get(dll.toLowerCase())?.get(ord) ?? 'ord' + ord;

// ---- Rich header ----

type Role = 'compiler' | 'linker' | 'other';
/** Product id blocks per Visual Studio generation: [first id, last id, name]. */
const GEN: [number, number, string][] = [
  [0x0002, 0x0059, 'Visual Studio .NET 2002 or older'],
  [0x005a, 0x006c, 'Visual Studio .NET 2003 (7.1)'],
  [0x006d, 0x0082, 'Visual Studio 2005 (8.0)'],
  [0x0083, 0x0097, 'Visual Studio 2008 (9.0)'],
  [0x0098, 0x00c6, 'Visual Studio 2010 (10.0)'],
  [0x00c7, 0x00d8, 'Visual Studio 2012 (11.0)'],
  [0x00d9, 0x00ea, 'Visual Studio 2013 (12.0)'],
  [0x00fd, 0x010e, 'Visual Studio 2015 or later (14.x)'],
];
/** From VS 2012 on each generation's ids run in this fixed order from the first id of its block. */
const BLOCK: [string, Role][] = [
  ['AliasObj', 'other'],
  ['Cvtpgd', 'other'],
  ['Cvtres', 'other'],
  ['Export', 'linker'],
  ['Implib', 'linker'],
  ['Linker', 'linker'],
  ['Masm', 'compiler'],
  ['C', 'compiler'],
  ['C++', 'compiler'],
  ['CVTCIL C', 'compiler'],
  ['CVTCIL C++', 'compiler'],
  ['LTCG C', 'compiler'],
  ['LTCG C++', 'compiler'],
  ['LTCG MSIL', 'compiler'],
  ['POGO_I C', 'compiler'],
  ['POGO_I C++', 'compiler'],
  ['POGO_O C', 'compiler'],
  ['POGO_O C++', 'compiler'],
];
/** Single ids of older generations, where the blocks are not in a fixed order. */
const OLD: Record<number, [string, Role]> = {
  0x01: ['Import0', 'other'],
  0x04: ['Linker', 'linker'],
  0x0a: ['C', 'compiler'],
  0x0b: ['C++', 'compiler'],
  0x5a: ['Linker', 'linker'],
  0x5c: ['Export', 'linker'],
  0x5d: ['Implib', 'linker'],
  0x5e: ['Cvtres', 'other'],
  0x5f: ['C', 'compiler'],
  0x60: ['C++', 'compiler'],
  0x6d: ['C', 'compiler'],
  0x6e: ['C++', 'compiler'],
  0x78: ['Linker', 'linker'],
  0x7a: ['Export', 'linker'],
  0x7b: ['Implib', 'linker'],
  0x7c: ['Cvtres', 'other'],
  0x7d: ['Masm', 'compiler'],
  0x83: ['C', 'compiler'],
  0x84: ['C++', 'compiler'],
  0x91: ['Linker', 'linker'],
  0x92: ['Export', 'linker'],
  0x93: ['Implib', 'linker'],
  0x94: ['Cvtres', 'other'],
  0x95: ['Masm', 'compiler'],
  0x9a: ['Cvtres', 'other'],
  0x9b: ['Export', 'linker'],
  0x9c: ['Implib', 'linker'],
  0x9d: ['Linker', 'linker'],
  0x9e: ['Masm', 'compiler'],
  0xaa: ['C', 'compiler'],
  0xab: ['C++', 'compiler'],
};
/**
 * Build numbers (the third part of the MSVC version 19.xx.build) of VS 2015 and later: [first, last, release, MSVC, unsure].
 * Checked on 2026-12-11 against Microsoft's own pages:
 * - https://learn.microsoft.com/cpp/overview/compiler-versions (Visual Studio version per _MSC_VER, every row; minimum
 *   _MSC_FULL_VER of VS 2019 16.8 = 192829333, 16.9 = 192829910, 16.10 = 192929917, 16.11 = 192930129)
 * - https://learn.microsoft.com/cpp/preprocessor/predefined-macros (_MSC_FULL_VER example 19.39.33519 = VS 2022 17.9.0)
 * The MSVC column (_MSC_VER) of every row matches that list. Microsoft pins build numbers only for 16.8 to 16.11 and
 * 17.9.0, so those rows are certain (16.8 to 16.11 run from one published minimum to the next); every other build
 * range comes from public build logs, not from Microsoft, and is marked unsure. A Rich entry holds only the build,
 * not the 19.xx part, so the release can be read from it only through these ranges.
 */
const BUILDS: [number, number, string, string, boolean?][] = [
  [23026, 23026, 'VS 2015 14.0', '19.00', true],
  [23506, 23506, 'VS 2015 Update 1', '19.00', true],
  [23918, 23918, 'VS 2015 Update 2', '19.00', true],
  [24123, 24247, 'VS 2015 Update 3', '19.00', true],
  [25017, 25017, 'VS 2017 15.0', '19.10', true],
  [25019, 25019, 'VS 2017 15.1/15.2', '19.10', true],
  [25506, 25508, 'VS 2017 15.3', '19.11', true],
  [25542, 25547, 'VS 2017 15.4', '19.11', true],
  [25830, 25835, 'VS 2017 15.5', '19.12', true],
  [26128, 26132, 'VS 2017 15.6', '19.13', true],
  [26428, 26433, 'VS 2017 15.7', '19.14', true],
  [26726, 26732, 'VS 2017 15.8', '19.15', true],
  [27023, 27054, 'VS 2017 15.9', '19.16', true],
  [27508, 27508, 'VS 2019 16.0', '19.20', true],
  [27702, 27702, 'VS 2019 16.1', '19.21', true],
  [27905, 27905, 'VS 2019 16.2', '19.22', true],
  [28105, 28107, 'VS 2019 16.3', '19.23', true],
  [28314, 28316, 'VS 2019 16.4', '19.24', true],
  [28610, 28614, 'VS 2019 16.5', '19.25', true],
  [28805, 28806, 'VS 2019 16.6', '19.26', true],
  [29110, 29112, 'VS 2019 16.7', '19.27', true],
  [29333, 29909, 'VS 2019 16.8', '19.28'],
  [29910, 29916, 'VS 2019 16.9', '19.28'],
  [29917, 30128, 'VS 2019 16.10', '19.29'],
  [30129, 30159, 'VS 2019 16.11', '19.29'],
  [30401, 30423, 'VS 2022 17.0 preview', '19.30', true],
  [30705, 30709, 'VS 2022 17.0', '19.30', true],
  [31103, 31107, 'VS 2022 17.1', '19.31', true],
  [31326, 31332, 'VS 2022 17.2', '19.32', true],
  [31627, 31630, 'VS 2022 17.3', '19.33', true],
  [31933, 31948, 'VS 2022 17.4', '19.34', true],
  [32215, 32217, 'VS 2022 17.5', '19.35', true],
  [32532, 32546, 'VS 2022 17.6', '19.36', true],
  [32822, 32826, 'VS 2022 17.7', '19.37', true],
  [33130, 33145, 'VS 2022 17.8', '19.38', true],
  [33519, 33519, 'VS 2022 17.9', '19.39'],
  [33520, 33523, 'VS 2022 17.9', '19.39', true],
  [33808, 33813, 'VS 2022 17.10', '19.40', true],
  [34120, 34123, 'VS 2022 17.11', '19.41', true],
  [34433, 34438, 'VS 2022 17.12', '19.42', true],
  [34808, 34810, 'VS 2022 17.13', '19.43', true],
  [35207, 35215, 'VS 2022 17.14', '19.44', true],
];
/** Release family when the build is not in the table: the boundaries between the first builds of each release. */
const FAMILY: [number, string][] = [
  [25000, 'VS 2015 (14.0)'],
  [27500, 'VS 2017 (15.x)'],
  [30400, 'VS 2019 (16.x)'],
  [Infinity, 'VS 2022 (17.x) or later'],
];

export interface RichTool {
  /** Tool name, e.g. "C++" or "Linker"; '' for an id outside the table. */
  tool: string;
  role: Role;
  /** Visual Studio generation or release, '' when the id is unknown. */
  vs: string;
  /** True when the build number itself is in the table (not only the id range). */
  exact: boolean;
  /** Set when the table row's build-to-release mapping is not confirmed by Microsoft's published list. */
  unsure?: true;
}

/** What a Rich header @comp.id names: tool, role and Visual Studio version. */
export function richTool(prod: number, build: number): RichTool {
  const gen = GEN.find(([a, z]) => prod >= a && prod <= z);
  let [tool, role]: [string, Role] = OLD[prod] ?? ['', 'other'];
  if (gen && gen[0] >= 0xc7) [tool, role] = BLOCK[prod - gen[0]] ?? ['', 'other'];
  if (!gen) return { tool, role, vs: '', exact: false };
  if (gen[0] !== 0xfd) return { tool, role, vs: gen[2], exact: false };
  const hit = BUILDS.find(([a, z]) => build >= a && build <= z);
  if (hit) return { tool, role, vs: `${hit[2]} (MSVC ${hit[3]}.${build})`, exact: true, ...(hit[4] ? { unsure: true as const } : {}) };
  return { tool, role, vs: FAMILY.find(([z]) => build < z)![1], exact: false };
}

/** The name a finding gives a tool of `richTool`, '' for one that is no compiler or linker. */
export const TOOL_NAME = (tool: string) =>
  tool === 'Linker' ? 'Microsoft linker' : tool === 'Masm' ? 'Microsoft Macro Assembler' : tool.endsWith('C++') ? 'MSVC C++ compiler' : tool.endsWith('C') ? 'MSVC C compiler' : tool === 'LTCG MSIL' ? 'MSVC (C++/CLI)' : '';

/** The decoded value of one Rich entry and, for compilers and the linker, a trait pointing at its 8 bytes. */
export function richEntry(B: Builder, o: number, id: number, count: number, valid: boolean) {
  const { t } = B;
  const prod = id >>> 16;
  const build = id & 0xffff;
  const x = richTool(prod, build);
  const name = TOOL_NAME(x.tool);
  if (name && x.vs && (x.role === 'compiler' || x.role === 'linker') && x.tool !== 'Export' && x.tool !== 'Implib') {
    const how = x.exact
      ? x.unsure
        ? t(`build ${build} is in the release table, as a likely match: ${x.vs}.`, `${build} derlemesi sürüm tablosunda olası eşleşme olarak var: ${x.vs}.`)
        : t(`build ${build} is in the release table: ${x.vs}.`, `${build} derlemesi sürüm tablosunda var: ${x.vs}.`)
      : t(`build ${build} is not in the release table, so only the generation is given, from the product id range: ${x.vs}.`, `${build} derlemesi sürüm tablosunda yok; bu yüzden yalnızca ürün kimliği aralığından çıkan kuşak verilir: ${x.vs}.`);
    B.trait({
      kind: x.role,
      name,
      detail: x.vs + ' · ' + t(`build ${build}`, `derleme ${build}`) + ` · ×${count}`,
      why:
        t(
          `The Rich header, a block the Microsoft linker writes into the DOS stub, lists product ${hx(prod)} (${x.tool}) used for ${count} object(s); `,
          `Microsoft bağlayıcısının DOS saplamasına yazdığı Rich başlığı, ${count} nesne için kullanılan ${hx(prod)} ürününü (${x.tool}) listeliyor; `,
        ) + how,
      notes: [
        t(
          'Rich header: Microsoft does not document the product ids; the meanings come from public write-ups of the header.',
          'Rich başlığı: Microsoft ürün kimliklerini belgelemez; anlamları başlık üzerine yayımlanmış kamuya açık incelemelerden gelir.',
        ),
        ...(x.unsure
          ? [
              t(
                'For a likely match, Microsoft publishes the compiler version (_MSC_VER) of the release but not the build number; the build-to-release mapping comes from public build logs.',
                'Olası eşleşmelerde Microsoft sürümün derleyici sürümünü (_MSC_VER) yayımlar ama derleme numarasını yayımlamaz; derlemeden sürüme eşleme kamuya açık derleme kayıtlarından gelir.',
              ),
            ]
          : []),
        ...(valid ? [] : [t('The Rich checksum does not match, so the header may have been edited.', 'Rich sağlaması uyuşmuyor; başlık sonradan değiştirilmiş olabilir.')]),
      ],
      o,
      n: 8,
    });
  }
  return `${hx(prod)}${x.tool ? ' ' + x.tool : ''} · ${t(`build ${build}`, `derleme ${build}`)}${x.vs ? ' · ' + x.vs : ''}`;
}

// ---- packers ----

/** Section names that packers and protectors give their sections, from their public documentation and output. */
export const PACKER_SECTIONS: Record<string, string> = {
  UPX0: 'UPX',
  UPX1: 'UPX',
  UPX2: 'UPX',
  '.aspack': 'ASPack',
  '.adata': 'ASPack',
  '.MPRESS1': 'MPRESS',
  '.MPRESS2': 'MPRESS',
  '.petite': 'Petite',
  '.nsp0': 'NsPack',
  '.nsp1': 'NsPack',
  '.nsp2': 'NsPack',
  '.themida': 'Themida',
  '.vmp0': 'VMProtect',
  '.vmp1': 'VMProtect',
  '.vmp2': 'VMProtect',
  '.enigma1': 'Enigma Protector',
  '.enigma2': 'Enigma Protector',
};

export interface Sec {
  name: string;
  /** File offset of the section header. */
  hdr: number;
  va: number;
  vs: number;
  rp: number;
  /** Raw size held by the file. */
  rs: number;
  ch: number;
  /** Entropy in bits per byte; -1 when skipped to cap the work on overlapping sections. */
  h: number;
}

/** Entropy, in bits per byte, above which an executable section counts as compressed or encrypted (see the calibration in packers). */
export const HOT = 7.4;

/** Packer traits: known section names, the UPX marker, and the high-entropy heuristic. */
export function packers(b: Uint8Array, B: Builder, all: Sec[], imports: number, hdrEnd: number) {
  const { t } = B;
  const named = new Set<string>();
  for (const s of all) {
    const p = Object.hasOwn(PACKER_SECTIONS, s.name) ? PACKER_SECTIONS[s.name] : undefined;
    if (!p || named.has(p)) continue;
    named.add(p);
    B.trait({
      kind: 'packer',
      name: p,
      why: t(
        `A section is named “${s.name}”, the name ${p} gives its sections. Names can be set by hand, so this is strong but not certain evidence.`,
        `Bir bölümün adı “${s.name}”; ${p} bölümlerine bu adı verir. Adlar elle de verilebilir; bu yüzden güçlü ama kesin olmayan bir kanıttır.`,
      ),
      o: s.hdr,
      n: 8,
    });
  }
  // UPX writes its version string, a NUL and "UPX!" into the PE headers, right after the section table; UPX 5.3.1 output
  // starts the marker in the last 3 bytes of the headers, so it may run into the first section's data
  const scanEnd = Math.min(b.length - 4, hdrEnd - 1, 0xfff);
  for (let i = 0; i <= scanEnd; i++) {
    if (b[i] !== 0x55 || b[i + 1] !== 0x50 || b[i + 2] !== 0x58 || b[i + 3] !== 0x21) continue;
    let v = i - 1;
    if (b[v] === 0) while (v > 0 && /[0-9.]/.test(String.fromCharCode(b[v - 1]!))) v--;
    const ver = v < i - 1 ? String.fromCharCode(...b.subarray(v, i - 1)) : '';
    B.group(t('Packer marker', 'Paketleyici işareti'));
    if (ver) B.add(v, i - v, 'str', t('UPX version', 'UPX sürümü'), ver, t('Version of the packer, NUL-terminated, written just before its marker.', 'Paketleyicinin sürümü; NUL ile biter, işaretinden hemen önce yazılır.'));
    B.add(i, 4, 'sig', t('UPX marker', 'UPX işareti'), 'UPX!', t('Start of the header UPX keeps about the packed program.', 'UPX’in paketlenmiş program hakkında tuttuğu başlığın başlangıcı.'));
    // the PE PackHeader is 32 bytes with its magic; what does not fit before the first section is left to that section
    B.add(i + 4, Math.min(28, hdrEnd - i - 4), 'hdr', 'UPX PackHeader', by(Math.min(28, hdrEnd - i - 4)), t('Rest of the UPX header: version, format, method, sizes and checksums of the packed program.', 'UPX başlığının kalanı: paketlenmiş programın sürümü, biçimi, yöntemi, boyutları ve sağlamaları.'));
    B.trait({
      kind: 'packer',
      name: 'UPX',
      ...(ver ? { detail: ver } : {}),
      why: t('The headers hold the “UPX!” marker of the UPX packer header' + (ver ? `, after the version string “${ver}”.` : '.'), 'Başlıklar UPX paketleyici başlığının “UPX!” işaretini taşıyor' + (ver ? `; önünde “${ver}” sürüm metni var.` : '.')),
      o: ver ? v : i,
      n: ver ? i + 4 - v : 4,
    });
    break;
  }
  // heuristic: compressed or encrypted code looks random; a loader then unpacks it into space the file does not hold.
  // Calibrated on 2026-12-11 (read-only, nothing copied) on the executable sections of at least 512 byte:
  // - 1 561 PE files of a Wine prefix (1 537 sections): entropy median 5.63, p90 6.18, p99 6.33, max 6.68;
  //   virtual/raw size over 4 in 2 of 1 539 sections; no file over 7.0.
  // - 1 761 Mach-O files of /usr/bin, /usr/sbin, /usr/libexec and /Applications (1 586 __TEXT,__text): median 6.13,
  //   p90 6.54, p99 6.95, max 7.23 (SIMD-heavy video codec plug-ins); 9 over 7.0, 1 over 7.2.
  // - real UPX 5.3.1 -9 output (test/fixtures/upx.exe): UPX1 7.70, from a table that compresses only to 70 %;
  //   of a table that compresses to 30 % (test/fixtures/upx-low.exe): UPX1 6.95, inside the native-code range.
  // No cutoff separates the two sets: 7.4 clears the densest native code seen with a margin, so it only catches
  // packed sections with a high-entropy payload, and a second sign is required. UPX itself is found by its section
  // names and its marker above, whatever the entropy.
  const exec = all.filter((s) => s.ch & 0x20000020);
  const hot = exec.find((s) => s.rs >= 512 && s.h > HOT);
  if (!hot) return;
  const stretched = exec.find((s) => s.vs > 4 * s.rs);
  const signs = [
    ...(stretched ? [t(`section “${stretched.name}” is ${stretched.vs} byte in memory but ${stretched.rs} byte in the file`, `“${stretched.name}” bölümü bellekte ${stretched.vs} byte, dosyada ${stretched.rs} byte`)] : []),
    ...(imports > 0 && imports <= 8 ? [t(`only ${imports} imported functions`, `yalnızca ${imports} içe aktarılan fonksiyon`)] : []),
  ];
  if (!signs.length) return;
  B.trait({
    kind: 'packer',
    name: t('Likely packed or encrypted', 'Büyük olasılıkla paketlenmiş ya da şifrelenmiş'),
    detail: `${hot.name} · ${t('entropy', 'entropi')} ${hot.h.toFixed(2)}`,
    why: t(
      `Heuristic, not proof: executable section “${hot.name}” has an entropy of ${hot.h.toFixed(2)} bits per byte (machine code is usually below 7), and ${signs.join(', and ')}. Compressed or encrypted code looks like that.`,
      `Sezgisel, kanıt değil: çalıştırılabilir “${hot.name}” bölümünün entropisi byte başına ${hot.h.toFixed(2)} bit (makine kodu genelde 7’nin altındadır) ve ${signs.join(', ayrıca ')}. Sıkıştırılmış ya da şifrelenmiş kod böyle görünür.`,
    ),
    o: hot.rp,
    n: hot.rs,
  });
}

// ---- .NET ----

const corBits = (t: T): Bit[] => [
  { at: 0, name: 'ILONLY', desc: t('Holds only CIL code, no native code.', 'Yalnızca CIL kodu taşır, yerel kod yok.') },
  { at: 1, name: '32BITREQUIRED', desc: t('Must run as a 32-bit process.', '32 bit süreç olarak çalışmalı.') },
  { at: 2, name: 'IL_LIBRARY', desc: t('Precompiled CIL library.', 'Önceden derlenmiş CIL kitaplığı.') },
  { at: 3, name: 'STRONGNAMESIGNED', desc: t('Signed with a strong name.', 'Güçlü adla imzalanmış.') },
  { at: 4, name: 'NATIVE_ENTRYPOINT', desc: t('The entry point is a native RVA, not a method token.', 'Giriş noktası bir yöntem belirteci değil, yerel bir RVA.') },
  { at: 16, name: 'TRACKDEBUGDATA', desc: t('Track debug data.', 'Hata ayıklama verisini izle.') },
  { at: 17, name: '32BITPREFERRED', desc: t('Prefer a 32-bit process where possible.', 'Mümkünse 32 bit süreç tercih edilir.') },
];

/** IMAGE_COR20_HEADER, the metadata root and its stream headers (ECMA-335 §II.24 and §II.25.3.3). */
export function dotnet(b: Uint8Array, B: Builder, r: Reader, q: number, rva: (x: number) => number) {
  const { t } = B;
  const L = b.length;
  if (q < 0 || q + 72 > L) return;
  B.group(t('CLR runtime header (.NET)', 'CLR çalışma zamanı başlığı (.NET)'));
  const dir = (k: string, name: string, desc = ''): [string, number, 'len', string, typeof hx, string][] => [
    [k + 'r', 4, 'len', name + ' · RVA', hx, desc],
    [k + 's', 4, 'len', name + t(' · size', ' · boyut'), by, ''],
  ];
  const h = seq(r, B, q, [
    ['cb', 4, 'len', 'cb', by, t('Size of this header, 72 byte.', 'Bu başlığın boyutu, 72 byte.')],
    ['maj', 2, 'hdr', 'MajorRuntimeVersion', String, t('Runtime header version; 2.5 for every runtime since .NET 2.0.', 'Çalışma zamanı başlık sürümü; .NET 2.0’dan beri hep 2.5.')],
    ['min', 2, 'hdr', 'MinorRuntimeVersion', String],
    ...dir('md', 'MetaData', t('Where the metadata root (BSJB) is.', 'Metadata kökünün (BSJB) yeri.')),
  ]);
  const flags = r.u32(h._end);
  const fl = corBits(t).filter((x) => flags & (1 << x.at)).map((x) => x.name);
  B.add(h._end, 4, 'hdr', 'Flags', hx(flags) + (fl.length ? ' · ' + fl.join(' | ') : ''), t('Runtime flags such as IL-only and 32-bit requirements.', 'IL-only ve 32 bit gereksinimi gibi çalışma zamanı bayrakları.'));
  B.bits(corBits(t));
  seq(r, B, h._end + 4, [
    ['ep', 4, 'hdr', 'EntryPointToken', hx, t('Metadata token of the Main method (0x06…: MethodDef), or an RVA when NATIVE_ENTRYPOINT is set.', 'Main yönteminin metadata belirteci (0x06…: MethodDef) ya da NATIVE_ENTRYPOINT açıksa bir RVA.')],
    ...dir('res', 'Resources'),
    ...dir('sn', 'StrongNameSignature'),
    ...dir('cm', 'CodeManagerTable'),
    ...dir('vt', 'VTableFixups'),
    ...dir('ex', 'ExportAddressTableJumps'),
    ...dir('mn', 'ManagedNativeHeader'),
  ]);
  const m = rva(Number(h.mdr ?? 0));
  const mdEnd = Math.min(L, m + Number(h.mds ?? 0));
  if (m < 0 || m + 20 > L || r.u32(m) !== 0x424a5342) return;
  B.group(t('.NET metadata root', '.NET metadata kökü'));
  B.add(m, 4, 'sig', 'Signature', 'BSJB', t('Magic of the metadata root (ECMA-335 §II.24.2.1), the initials of its four original developers.', 'Metadata kökünün imzası (ECMA-335 §II.24.2.1); dört ilk geliştiricisinin baş harfleri.'));
  seq(r, B, m + 4, [
    ['maj', 2, 'hdr', 'MajorVersion', String],
    ['min', 2, 'hdr', 'MinorVersion', String],
    ['res', 4, 'hdr', 'Reserved', hx],
  ]);
  const vlen = r.u32(m + 12);
  B.add(m + 12, 4, 'len', 'Length', by(vlen), t('Length of the version string, padded to 4 byte.', 'Sürüm metninin uzunluğu; 4 byte’a tamamlanır.'));
  if (vlen > 255 || m + 16 + vlen + 4 > L) return;
  const version = r.str(m + 16, vlen).replace(/\0.*$/s, '');
  B.add(m + 16, vlen, 'str', 'Version', version, t('The runtime the assembly was built against.', 'Derlemenin (assembly) hedeflediği çalışma zamanı.'));
  let p = m + 16 + vlen;
  B.add(p, 2, 'hdr', 'Flags', hx(r.u16(p)), t('Reserved, 0.', 'Ayrılmış, 0.'));
  const ns = Math.min(r.u16(p + 2), 16);
  B.add(p + 2, 2, 'len', 'Streams', String(r.u16(p + 2)), t('Number of stream headers that follow.', 'Ardından gelen akış (stream) başlığı sayısı.'));
  p += 4;
  const streams: string[] = [];
  for (let i = 0; i < ns && p + 8 < L; i++) {
    let e = p + 8;
    while (e < L && b[e] && e - p < 40) e++;
    const name = r.str(p + 8, e - p - 8);
    const nameLen = (e - p - 8 + 4) & ~3;
    const off = r.u32(p);
    const size = r.u32(p + 4);
    B.group(t('.NET stream header · ', '.NET akış başlığı · ') + name);
    B.add(p, 4, 'len', 'Offset', hx(off), t('Offset of the stream from the metadata root.', 'Akışın metadata köküne göre ofseti.'));
    B.add(p + 4, 4, 'len', 'Size', by(size));
    B.add(p + 8, nameLen, 'str', 'Name', name, Object.hasOwn(STREAM(t), name) ? STREAM(t)[name] : '');
    const so = m + off;
    if (off && so < mdEnd) {
      B.group(t('.NET stream · ', '.NET akışı · ') + name);
      B.add(so, Math.min(size, mdEnd - so), name === '#Strings' || name === '#US' ? 'str' : 'dat', name, by(size), Object.hasOwn(STREAM(t), name) ? STREAM(t)[name] : '');
    }
    streams.push(name);
    p += 8 + nameLen;
  }
  const on = [fl.includes('ILONLY') ? t('IL-only', 'yalnızca IL') : t('mixed native and IL', 'yerel ve IL karışık'), // 32BITPREFERRED is only meaningful together with 32BITREQUIRED, and the pair means "AnyCPU, 32-bit preferred"
    ...(fl.includes('32BITPREFERRED') ? [t('32-bit preferred', '32 bit tercihli')] : fl.includes('32BITREQUIRED') ? [t('32-bit required', '32 bit zorunlu')] : [])];
  B.trait({
    kind: 'language',
    name: '.NET (CIL)',
    detail: `${version} · ${on.join(' · ')}`,
    why: t(
      `Data directory 14 points at a CLR runtime header, and the metadata root it names starts with “BSJB” and the runtime version “${version}”; streams: ${streams.join(', ')}. Flags ${hx(flags)}.`,
      `14 numaralı veri dizini bir CLR çalışma zamanı başlığını gösteriyor; onun gösterdiği metadata kökü “BSJB” ve “${version}” çalışma zamanı sürümüyle başlıyor; akışlar: ${streams.join(', ')}. Bayraklar ${hx(flags)}.`,
    ),
    o: m,
    n: 16 + vlen,
  });
}
const STREAM = (t: T): Record<string, string> => ({
  '#~': t('Metadata tables (compressed): types, methods, fields, references.', 'Metadata tabloları (sıkıştırılmış): türler, yöntemler, alanlar, başvurular.'),
  '#-': t('Metadata tables (uncompressed, edit-and-continue).', 'Metadata tabloları (sıkıştırılmamış, düzenle-ve-devam et).'),
  '#Strings': t('Identifier names, UTF-8, NUL-terminated.', 'Tanımlayıcı adları; UTF-8, NUL ile biten.'),
  '#US': t('User strings: the string literals of the code, UTF-16.', 'Kullanıcı string’leri: koddaki string sabitleri, UTF-16.'),
  '#GUID': t('GUIDs, 16 byte each; the first is the module version id.', 'GUID’ler, her biri 16 byte; ilki modül sürüm kimliği.'),
  '#Blob': t('Signatures, constants and other binary values.', 'İmzalar, sabitler ve diğer ikili değerler.'),
});

// ---- debug directory ----

const DEBUG_TYPE: Record<number, string> = { 0: 'UNKNOWN', 1: 'COFF', 2: 'CODEVIEW', 3: 'FPO', 4: 'MISC', 5: 'EXCEPTION', 6: 'FIXUP', 7: 'OMAP_TO_SRC', 8: 'OMAP_FROM_SRC', 9: 'BORLAND', 10: 'RESERVED10', 11: 'CLSID', 12: 'VC_FEATURE', 13: 'POGO', 14: 'ILTCG', 15: 'MPX', 16: 'REPRO', 17: 'EMBEDDED_PORTABLE_PDB', 19: 'PDBCHECKSUM', 20: 'EX_DLLCHARACTERISTICS', 21: 'R2R_PERFMAP' };
const guid = (b: Uint8Array, o: number) => {
  const h = (a: number, z: number, rev: boolean) => {
    const x = Array.from(b.subarray(o + a, o + z), (v) => v.toString(16).padStart(2, '0').toUpperCase());
    return (rev ? x.reverse() : x).join('');
  };
  return `{${h(0, 4, true)}-${h(4, 6, true)}-${h(6, 8, true)}-${h(8, 10, false)}-${h(10, 16, false)}}`;
};

/** IMAGE_DEBUG_DIRECTORY entries and their CodeView records (RSDS, NB10). */
export function debugDir(b: Uint8Array, B: Builder, r: Reader, q: number, size: number, rva: (x: number) => number) {
  const { t } = B;
  const L = b.length;
  if (q < 0) return;
  for (let i = 0; i < Math.min(Math.floor(size / 28), 16) && q + 28 * (i + 1) <= L; i++) {
    const e = q + 28 * i;
    const type = r.u32(e + 12);
    B.group(t('Debug directory · ', 'Hata ayıklama dizini · ') + (DEBUG_TYPE[type] ?? type));
    const d = seq(r, B, e, [
      ['ch', 4, 'hdr', 'Characteristics', hx, t('Reserved, 0.', 'Ayrılmış, 0.')],
      ['ts', 4, 'hdr', 'TimeDateStamp', hx, t('When the debug data was made; reproducible builds store a hash.', 'Hata ayıklama verisinin üretildiği zaman; yeniden üretilebilir derlemeler bir özet saklar.')],
      ['maj', 2, 'hdr', 'MajorVersion', String],
      ['min', 2, 'hdr', 'MinorVersion', hx, t('0x504D (“PM”) marks a portable PDB for .NET.', '0x504D (“PM”) .NET için taşınabilir PDB’yi işaret eder.')],
      ['type', 4, 'hdr', 'Type', (x) => `${x} · ${DEBUG_TYPE[Number(x)] ?? '?'}`, t('Kind of debug data: CODEVIEW names the PDB file, REPRO marks a deterministic build, POGO lists profile-guided sections.', 'Hata ayıklama verisinin türü: CODEVIEW PDB dosyasını adlandırır, REPRO belirlenimci derlemeyi işaret eder, POGO profil güdümlü bölümleri listeler.')],
      ['size', 4, 'len', 'SizeOfData', by],
      ['addr', 4, 'len', 'AddressOfRawData', hx, t('RVA of the debug data once loaded; 0 if not loaded.', 'Yüklendikten sonra hata ayıklama verisinin RVA’sı; yüklenmiyorsa 0.')],
      ['ptr', 4, 'len', 'PointerToRawData', hx, t('File offset of the debug data.', 'Hata ayıklama verisinin dosya ofseti.')],
    ]);
    const n = Number(d.size ?? 0);
    const p = Number(d.ptr ?? 0) || (Number(d.addr ?? 0) ? rva(Number(d.addr)) : -1);
    if (!n || p <= 0 || p >= L) continue;
    const end = Math.min(L, p + n);
    const sig = r.str(p, 4);
    if (type === 2 && (sig === 'RSDS' || sig === 'NB10')) {
      const head = sig === 'RSDS' ? 24 : 16;
      if (p + head >= end) continue;
      B.group(t('CodeView record · ', 'CodeView kaydı · ') + sig);
      B.add(p, 4, 'sig', 'CvSignature', sig, t('RSDS: PDB 7.0 record with a GUID; NB10: older PDB 2.0 record with a timestamp.', 'RSDS: GUID’li PDB 7.0 kaydı; NB10: zaman damgalı eski PDB 2.0 kaydı.'));
      let id: string;
      if (sig === 'RSDS') {
        id = guid(b, p + 4);
        B.add(p + 4, 16, 'hdr', 'Guid', id, t('Pairs this file with its PDB: the debugger loads a PDB only when GUID and age match.', 'Bu dosyayı PDB’siyle eşler: hata ayıklayıcı PDB’yi yalnızca GUID ve age eşleşirse yükler.'));
      } else {
        id = hx(r.u32(p + 8));
        B.add(p + 4, 4, 'len', 'Offset', hx(r.u32(p + 4)));
        B.add(p + 8, 4, 'hdr', 'Signature', id, t('Timestamp that pairs this file with its PDB.', 'Bu dosyayı PDB’siyle eşleyen zaman damgası.'));
      }
      const age = r.u32(p + head - 4);
      B.add(p + head - 4, 4, 'hdr', 'Age', String(age), t('Incremented each time the PDB is updated.', 'PDB her güncellendiğinde artar.'));
      let z = p + head;
      while (z < end && b[z]) z++;
      const path = new TextDecoder().decode(b.subarray(p + head, z));
      B.add(p + head, Math.min(z + 1, end) - p - head, 'str', t('PDB path', 'PDB yolu'), path, t('Where the linker wrote the program database, as seen on the build machine.', 'Bağlayıcının program veritabanını yazdığı yer; derleme makinesinde görüldüğü gibi.'));
      if (z + 1 < end) B.add(z + 1, end - z - 1, 'dat', t('Padding', 'Dolgu'), by(end - z - 1));
      B.trait({
        kind: 'debug',
        name: `PDB (CodeView ${sig})`,
        detail: path + ` · ${id} · age ${age}`,
        why: t(
          `A debug directory entry of type CODEVIEW points at a “${sig}” record: the linker stored the path of the program database and the ${sig === 'RSDS' ? 'GUID' : 'timestamp'} and age that pair it with this file.`,
          `CODEVIEW türündeki bir hata ayıklama dizini kaydı bir “${sig}” kaydını gösteriyor: bağlayıcı program veritabanının yolunu ve onu bu dosyayla eşleyen ${sig === 'RSDS' ? 'GUID' : 'zaman damgası'} ile age değerini saklamış.`,
        ),
        o: p,
        n: Math.min(z + 1, end) - p,
      });
    } else {
      B.group(t('Debug data · ', 'Hata ayıklama verisi · ') + (DEBUG_TYPE[type] ?? type));
      B.add(p, end - p, 'dat', t('Debug data', 'Hata ayıklama verisi'), by(end - p), t('Data of the debug directory entry above.', 'Yukarıdaki hata ayıklama dizini kaydının verisi.'));
    }
  }
}

// ---- Authenticode ----

interface Tlv {
  o: number;
  vs: number;
  ve: number;
  /** Identifier byte (class, constructed bit and tag). */
  id: number;
}
function tlv(b: Uint8Array, p: number, end: number): Tlv | null {
  if (p + 2 > end) return null;
  const id = b[p]!;
  if ((id & 0x1f) === 0x1f) return null;
  let q = p + 1;
  let len = b[q++]!;
  if (len === 0x80) return null;
  if (len > 0x80) {
    const n = len & 0x7f;
    if (n > 4 || q + n > end) return null;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + b[q++]!;
  }
  return q + len > end ? null : { o: p, vs: q, ve: q + len, id };
}
function kids(b: Uint8Array, n: Tlv) {
  const out: Tlv[] = [];
  for (let p = n.vs; p < n.ve && out.length < 64; ) {
    const c = tlv(b, p, n.ve);
    if (!c) break;
    out.push(c);
    p = c.ve;
  }
  return out;
}
const OIDS: Record<string, string> = {
  '2a864886f70d010702': 'signedData',
  '2a864886f70d010701': 'data',
  '2b060104018237020104': 'SpcIndirectDataContent',
  '608648016503040201': 'SHA-256',
  '608648016503040202': 'SHA-384',
  '608648016503040203': 'SHA-512',
  '2b0e03021a': 'SHA-1',
  '2a864886f70d0205': 'MD5',
  '2a864886f70d010101': 'RSA',
  '2a864886f70d010105': 'SHA-1 with RSA',
  '2a864886f70d01010b': 'SHA-256 with RSA',
  '2a864886f70d01010c': 'SHA-384 with RSA',
  '2a864886f70d01010d': 'SHA-512 with RSA',
  '2a8648ce3d040302': 'ECDSA with SHA-256',
  '2a8648ce3d040303': 'ECDSA with SHA-384',
};
const oid = (b: Uint8Array, n?: Tlv) => (n && n.id === 6 ? Array.from(b.subarray(n.vs, n.ve), (x) => x.toString(16).padStart(2, '0')).join('') : '');
const oidName = (b: Uint8Array, n?: Tlv) => OIDS[oid(b, n)] ?? (n ? 'OID ' + oid(b, n) : '?');
/** The common name (2.5.4.3) of an X.501 Name, or its first attribute value. */
function cn(b: Uint8Array, name?: Tlv) {
  let first = '';
  for (const rdn of name ? kids(b, name) : [])
    for (const atv of kids(b, rdn)) {
      const [o, v] = kids(b, atv);
      if (!v) continue;
      // no argument spread: a file-controlled length past ~125k chars overflows the call stack
      const s = new TextDecoder(v.id === 0x1e ? 'utf-16be' : 'utf-8').decode(b.subarray(v.vs, v.ve));
      if (oid(b, o) === '550403') return s;
      first ||= s;
    }
  return first;
}
const same = (b: Uint8Array, x?: Tlv, y?: Tlv) => !!x && !!y && x.ve - x.o === y.ve - y.o && b.subarray(x.o, x.ve).every((v, i) => v === b[y.o + i]);

/** The PKCS#7 SignedData of a WIN_CERTIFICATE at [a, z): structure, embedded certificates, signer. Nothing is verified. */
export function authenticode(b: Uint8Array, B: Builder, a: number, z: number, group: string) {
  const { t } = B;
  const root = tlv(b, a, z);
  const [ct, wrap] = root ? kids(b, root) : [];
  const sd = wrap ? kids(b, wrap)[0] : undefined;
  if (!root || !ct || !wrap || !sd || oidName(b, ct) !== 'signedData') return false;
  const head = (n: Tlv, name: string, desc = '') => B.add(n.o, n.vs - n.o, 'len', name, by(n.ve - n.vs), desc);
  head(root, 'ContentInfo', t('PKCS#7 / CMS ContentInfo (RFC 5652): a content type and the content.', 'PKCS#7 / CMS ContentInfo (RFC 5652): bir içerik türü ve içeriğin kendisi.'));
  B.add(ct.o, ct.ve - ct.o, 'hdr', 'contentType', 'signedData', t('1.2.840.113549.1.7.2: the content is SignedData.', '1.2.840.113549.1.7.2: içerik SignedData’dır.'));
  head(wrap, 'content [0]');
  head(sd, 'SignedData');
  const parts = kids(b, sd);
  const certs: Tlv[] = [];
  let signer: { cert?: Tlv; issuer?: Tlv; at: Tlv } | undefined;
  for (const x of parts) {
    if (x.id === 2) B.add(x.o, x.ve - x.o, 'hdr', 'version', String(b[x.ve - 1]), t('SignedData version; Authenticode uses 1.', 'SignedData sürümü; Authenticode 1 kullanır.'));
    else if (x.id === 0x31 && x === parts[1]) B.add(x.o, x.ve - x.o, 'hdr', 'digestAlgorithms', kids(b, x).map((y) => oidName(b, kids(b, y)[0])).join(', '), t('Hash algorithms the signers used.', 'İmzalayanların kullandığı özet algoritmaları.'));
    else if (x.id === 0x30) {
      const c = kids(b, x)[0];
      const kind = oidName(b, c);
      B.add(x.o, x.ve - x.o, 'dat', 'contentInfo', kind, kind === 'SpcIndirectDataContent' ? t('Authenticode’s signed content: the hash of the file, computed without the checksum, this directory entry and the certificate table.', 'Authenticode’un imzalı içeriği: dosyanın özeti; sağlama, bu dizin kaydı ve sertifika tablosu hariç hesaplanır.') : t('The signed content; Authenticode expects SpcIndirectDataContent here.', 'İmzalı içerik; Authenticode burada SpcIndirectDataContent bekler.'));
    } else if (x.id === 0xa0) {
      head(x, 'certificates [0]', t('The certificates that come with the signature: the signer’s and usually its chain.', 'İmzayla gelen sertifikalar: imzalayanınki ve genelde zinciri.'));
      for (const c of kids(b, x)) {
        certs.push(c);
        B.group(group);
        try {
          x509CertAt(b, B, c.o, c.ve);
        } catch {
          B.add(c.o, c.ve - c.o, 'dat', t('Certificate', 'Sertifika'), by(c.ve - c.o));
        }
      }
      B.group(group);
    } else if (x.id === 0xa1) B.add(x.o, x.ve - x.o, 'dat', 'crls [1]', by(x.ve - x.vs));
    else if (x.id === 0x31) {
      head(x, 'signerInfos', t('One SignerInfo per signer.', 'Her imzalayan için bir SignerInfo.'));
      for (const si of kids(b, x)) {
        head(si, 'SignerInfo');
        const [ver, sid, ...rest] = kids(b, si);
        if (ver) B.add(ver.o, ver.ve - ver.o, 'hdr', 'version', String(b[ver.ve - 1]));
        if (sid) {
          const [iss, serial] = kids(b, sid);
          // issuerAndSerialNumber: the signer's certificate is the one with this issuer and serial
          const cert = certs.find((c) => {
            const tbs = kids(b, c)[0];
            const f = tbs ? kids(b, tbs) : [];
            const s = f[0]?.id === 0xa0 ? 1 : 0;
            return same(b, f[s], serial) && same(b, f[s + 2], iss);
          });
          signer ??= { cert, issuer: iss, at: sid };
          B.add(sid.o, sid.ve - sid.o, 'hdr', 'issuerAndSerialNumber', (iss ? cn(b, iss) : '?') + (cert ? t(' · matches an embedded certificate', ' · gömülü bir sertifikayla eşleşiyor') : ''), t('Names the signer’s certificate by its issuer and serial number.', 'İmzalayanın sertifikasını düzenleyeni ve seri numarasıyla adlandırır.'));
        }
        for (const y of rest) {
          const tag = y.id;
          const [name, k, desc] =
            tag === 0xa0
              ? ['signedAttrs [0]', 'dat' as const, t('Signed attributes: content type, message digest, program name.', 'İmzalı öznitelikler: içerik türü, ileti özeti, program adı.')]
              : tag === 0xa1
                ? ['unsignedAttrs [1]', 'dat' as const, t('Unsigned attributes, e.g. a timestamp countersignature.', 'İmzasız öznitelikler, ör. zaman damgası karşı imzası.')]
                : tag === 0x04
                  ? ['signature', 'chk' as const, t('The signer’s signature. It is not verified here.', 'İmzalayanın imzası. Burada doğrulanmaz.')]
                  : [y === rest[0] ? 'digestAlgorithm' : 'signatureAlgorithm', 'hdr' as const, ''];
          B.add(y.o, y.ve - y.o, k, name, tag === 0x30 ? oidName(b, kids(b, y)[0]) : by(y.ve - y.vs), desc);
        }
      }
    }
  }
  if (root.ve < z) B.add(root.ve, z - root.ve, 'dat', t('Padding', 'Dolgu'), by(z - root.ve), t('Zero bytes that pad the entry to 8 byte.', 'Kaydı 8 byte’a tamamlayan sıfır byte’lar.'));
  if (!signer) return true;
  const tbs = signer.cert ? kids(b, kids(b, signer.cert)[0]!) : [];
  const s = tbs[0]?.id === 0xa0 ? 1 : 0;
  const subject = tbs[s + 4];
  const who = cn(b, subject) || '?';
  const by_ = cn(b, signer.issuer) || '?';
  B.trait({
    kind: 'signature',
    name: 'Authenticode',
    detail: t(`${who} · issued by ${by_}`, `${who} · düzenleyen ${by_}`),
    why:
      t(
        'The certificate table (data directory 4, a file offset) holds a PKCS#7 SignedData; its SignerInfo names the certificate by issuer and serial number, ',
        'Sertifika tablosu (4 numaralı veri dizini, bir dosya ofseti) bir PKCS#7 SignedData taşıyor; SignerInfo sertifikayı düzenleyeni ve seri numarasıyla adlandırıyor, ',
      ) +
      (subject ? t('and the matching embedded certificate has this subject. ', 've eşleşen gömülü sertifikanın konusu bu. ') : t('but no embedded certificate matches it. ', 'ama hiçbir gömülü sertifika eşleşmiyor. ')) +
      t('The signature, the file hash and the certificate chain are not verified here, so this says who claims to have signed, not that the signature is valid.', 'İmza, dosya özeti ve sertifika zinciri burada doğrulanmaz; bu yüzden bu, imzanın geçerli olduğunu değil, kimin imzaladığını iddia ettiğini söyler.'),
    o: subject ? subject.o : signer.at.o,
    n: subject ? subject.ve - subject.o : signer.at.ve - signer.at.o,
  });
  return true;
}
