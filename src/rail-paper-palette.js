// The train map shares national coordinates with the street maps and has its own paper and inks.
const paper = {
  day: {
    sea:'#dceae6', land:'#f6f0e2', haloOuter:'#c6deda', haloGap:'#e4efea', haloInner:'#a8c7c2',
    boundary:'#cbc9b6', watermark:'#768e88', rail:'#365565', vermilion:'#99604a', pine:'#547568',
    railHalo:'#f7f2e4', railInlay:'#fff9e9', personal:'#8b6242', route:'#b14d31', routeHalo:'#fff6df',
    plate:'#fffcf2', ink:'#263f42', frame:'#596e70', station:'#fff7e5', muted:'#516965'
  },
  night: {
    sea:'#152b39', land:'#344449', haloOuter:'#253e4a', haloGap:'#1d333f', haloInner:'#789196',
    boundary:'#52615e', watermark:'#91a6a5', rail:'#a6c5c8', vermilion:'#c89579', pine:'#9bb7a2',
    railHalo:'#536468', railInlay:'#344752', personal:'#d8ae80', route:'#ffbd77', routeHalo:'#293a40',
    plate:'#283940', ink:'#f0ead8', frame:'#9bada6', station:'#dbe2ce', muted:'#c4d1c9'
  }
};
export const railPaperPalette = theme => paper[theme === 'night' ? 'night' : 'day'];
