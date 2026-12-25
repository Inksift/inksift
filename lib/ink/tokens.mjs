// Read-only ERC-20 discovery on Ink. All calls in one probe use the same block.
// The output describes a contract's observable interface, not its legitimacy.
const MULTICALL = '0xca11bde05977b3631167028862be2a173976ca11';
const MAX_GROUP = 16;
const word = x => x.toString(16).padStart(64, '0');
const checks = [
  '18160ddd',                                    // totalSupply()
  '70a08231' + word(1),                          // balanceOf(address)
  'dd62ed3e' + word(1) + word(2),                // allowance(owner,spender)
  '01ffc9a7' + '80ac58cd'.padEnd(64, '0'),       // ERC-721 via ERC-165
  '01ffc9a7' + 'd9b67a26'.padEnd(64, '0'),       // ERC-1155 via ERC-165
  'ffffffff',                                    // reject permissive fallback stubs
  '313ce567', '06fdde03', '95d89b41'             // decimals(), name(), symbol()
];
const texts = new TextDecoder('utf-8', {fatal: true});

function aggregate(addresses) {
  // aggregate3((address,bool,bytes)[]). Tuple offsets start after the array length.
  const tuples = [];
  function add(to, data, optional) {
    tuples.push(word(to.slice(2)) + word(optional ? 1 : 0) + word(96) +
      word(data.length / 2) + data.padEnd(Math.ceil(data.length / 64) * 64, '0'));
  }
  for (const a of addresses) for (const selector of checks) add(a, selector, true);
  add(MULTICALL, '42cbb15c', false); // getBlockNumber() checks the end of this batch
  let offset = tuples.length * 32;
  const offsets = tuples.map(t => {
    const start = offset;
    offset += t.length / 2;
    return word(start);
  });
  return '0x82ad56cb' + word(32) + word(tuples.length) + offsets.join('') + tuples.join('');
}

class InvalidBatch extends Error {}
function invalid() { throw new InvalidBatch('Malformed Multicall3 response'); }

function unpack(hex, count, height) {
  if (typeof hex !== 'string') invalid();
  if (hex.length > 512 * 1024) throw Error('Multicall3 response too large');
  if (!/^0x[0-9a-f]+$/i.test(hex)) invalid();
  const data = hex.slice(2);
  const at = p => {
    if (p < 0 || p + 64 > data.length) invalid();
    const n = Number('0x' + data.slice(p, p + 64));
    if (!Number.isSafeInteger(n)) invalid();
    return n;
  };
  if (at(0) !== 32 || at(64) !== count) invalid();
  const out = [];
  let next = 128 + count * 64;
  for (let i = 0; i < count; ++i) {
    const tuple = 128 + 2 * at(128 + i * 64);
    if (tuple !== next || at(tuple + 64) !== 64) invalid();
    const ok = at(tuple), size = at(tuple + 128), pos = tuple + 192;
    next = pos + 64 * Math.ceil(size / 32);
    if (ok > 1 || next > data.length) invalid();
    // A target with a large return value cannot expand another token's metadata.
    out.push(ok && size <= 4096 ? data.slice(pos, pos + 2 * size) : null);
  }
  if (next !== data.length) invalid();
  if (out.pop()?.toLowerCase() !== word(height)) throw Error('Ink RPC returned a different block');
  return out;
}

function field(hex, limit) {
  if (!hex || hex.length < 64) return null;
  let raw;
  if (hex.length === 64) raw = hex; // legacy bytes32
  else {
    if (hex.length < 128 || hex.slice(0, 64) !== word(32)) return null;
    const len = Number('0x' + hex.slice(64, 128));
    if (!len || len > 4032 || 128 + 2 * len > hex.length) return null;
    raw = hex.slice(128, 128 + 2 * len);
  }
  const bytes = Uint8Array.from(raw.match(/../g), pair => parseInt(pair, 16));
  try {
    const value = texts.decode(bytes)
      .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
      .trim();
    return [...value].slice(0, limit).join('') || null;
  } catch { return null; }
}

function classify([supply, balance, allowance, nft, multiToken, fallback, dec, name, symbol]) {
  if (![supply, balance, allowance].every(v => v?.length === 64)) return null;
  if (nft === word(1) || multiToken === word(1) || fallback?.length === 64) return null;
  const d = dec?.length === 64 ? Number('0x' + dec) : NaN;
  return {
    name: field(name, 192) || 'Unnamed token',
    symbol: field(symbol, 64) || '—',
    decimals: d <= 255 ? d : null,
    supply: BigInt('0x' + supply).toString()
  };
}

// Split only per-call execution or ABI failures. Network/transport failures must
// stop the checkpoint so that indexing can retry the same block range.
function canSplit(error) {
  return error instanceof InvalidBatch ||
    /execution reverted|out of gas|gas required exceeds|exceeds (?:block )?gas limit|return data too large|response (?:size exceeded|too large)|request entity too large|\b413\b/i.test(error?.message || '');
}

export async function probe(addresses, height, rpc) {
  if (!Number.isSafeInteger(height) || height < 0) throw Error('Invalid Ink block');
  const list = [...new Set(Array.from(addresses, a => {
    if (!/^0x[0-9a-f]{40}$/i.test(a)) throw Error('Invalid token address');
    return a.toLowerCase();
  }))];
  const tokens = new Map();
  async function scan(group) {
    let rows;
    try {
      const raw = await rpc('eth_call', [
        {to: MULTICALL, data: aggregate(group), gas: '0x7a1200'}, '0x' + height.toString(16)
      ]);
      rows = unpack(raw, checks.length * group.length + 1, height);
    } catch (error) {
      if (!canSplit(error)) throw error;
      // Isolate deterministic execution failures to the offending contract.
      if (group.length === 1) {
        if (error instanceof InvalidBatch) throw error;
        return;
      }
      const mid = Math.floor(group.length / 2);
      await scan(group.slice(0, mid));
      await scan(group.slice(mid));
      return;
    }
    group.forEach((a, i) => {
      const token = classify(rows.slice(i * checks.length, (i + 1) * checks.length));
      if (token) tokens.set(a, token);
    });
  }
  for (let i = 0; i < list.length; i += MAX_GROUP * 3) {
    const calls=[];
    for (let j=i;j<Math.min(i+MAX_GROUP*3,list.length);j+=MAX_GROUP) calls.push(scan(list.slice(j,j+MAX_GROUP)));
    await Promise.all(calls);
  }
  return tokens;
}
