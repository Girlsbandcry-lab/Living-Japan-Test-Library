// HD-INDEPENDENT-TEST — one install source and a separate account namespace.
export const testChannel = { repo:'https://github.com/Girlsbandcry-lab/Living-Japan-Test-Library', branch:'test' };
export const vaultName = name => name.replace(/^living-japan-/, 'huodian-map-');
export const registryFile = vaultName('living-japan-region-packs.json');
