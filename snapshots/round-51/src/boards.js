export const JAPAN_BOARD_ID = 'japan';
const originalJapan = { id: JAPAN_BOARD_ID, name: '日本（原有地区资料）', period: '现代', groups: [], places: [], materials: [], maps: [] };
export const BOARD_DEFINITIONS = [originalJapan, ...[
  {
    "id": "modern-china-taiwan",
    "name": "中国",
    "period": "现代",
    "maps": [
      {
        "name": "地区与周边",
        "id": "data/boards/modern-china-taiwan/中国及台湾.svg",
        "path": "data/boards/modern-china-taiwan/中国.svg",
        "geoReference": {
          "lon0": 105.5,
          "lat0": 35.5,
          "kx": 14.377488801741409,
          "ky": 17.660256410256412,
          "cx": 617.5,
          "cy": 416.5,
          "width": 1235,
          "height": 825,
          "mapFrame": [
            12,
            54,
            1211,
            725
          ]
        }
      }
    ],
    "directoryPath": "data/boards/modern-china-taiwan/地区目录.json",
    "materialsPath": "data/boards/modern-china-taiwan/词条清单.json"
  },
  {
    "id": "modern-korea",
    "name": "韩国",
    "period": "现代",
    "maps": [
      {
        "name": "地区与周边",
        "path": "data/boards/modern-korea/韩国.svg",
        "geoReference": {
          "lon0": 128.0,
          "lat0": 37.85,
          "kx": 46.482963349127935,
          "ky": 58.86752136752135,
          "cx": 579.5,
          "cy": 416.5,
          "width": 1159,
          "height": 825,
          "mapFrame": [
            12,
            54,
            1135,
            725
          ]
        }
      }
    ],
    "directoryPath": "data/boards/modern-korea/地区目录.json",
    "materialsPath": "data/boards/modern-korea/词条清单.json"
  },
  {
    "id": "modern-north-america",
    "name": "美国、加拿大及墨西哥",
    "period": "现代",
    "maps": [
      {
        "name": "地区与周边",
        "path": "data/boards/modern-north-america/美国、加拿大及墨西哥.svg",
        "geoReference": {
          "lon0": -111.0,
          "lat0": 47.6,
          "kx": 8.097310974495553,
          "ky": 12.008426966292133,
          "cx": 625.0,
          "cy": 504.0,
          "width": 1250,
          "height": 1000,
          "mapFrame": [
            12,
            54,
            1226,
            900
          ]
        }
      }
    ],
    "directoryPath": "data/boards/modern-north-america/地区目录.json",
    "materialsPath": "data/boards/modern-north-america/词条清单.json"
  },
  {
    "id": "modern-europe",
    "name": "欧洲",
    "period": "现代",
    "maps": [
      {
        "name": "地区与周边",
        "path": "data/boards/modern-europe/欧洲.svg",
        "geoReference": {
          "lon0": 19.0,
          "lat0": 53.25,
          "kx": 10.703793990728348,
          "ky": 17.88961038961039,
          "cx": 587.0,
          "cy": 416.5,
          "width": 1174,
          "height": 825,
          "mapFrame": [
            12,
            54,
            1150,
            725
          ]
        }
      }
    ],
    "directoryPath": "data/boards/modern-europe/地区目录.json",
    "materialsPath": "data/boards/modern-europe/词条清单.json"
  },
  {
    "id": "modern-middle-east",
    "name": "中东",
    "period": "现代",
    "maps": [
      {
        "name": "地区与周边",
        "path": "data/boards/modern-middle-east/中东.svg",
        "geoReference": {
          "lon0": 45.25,
          "lat0": 27.15,
          "kx": 18.9739947832797,
          "ky": 21.323529411764707,
          "cx": 504.5,
          "cy": 416.5,
          "width": 1009,
          "height": 825,
          "mapFrame": [
            12,
            54,
            985,
            725
          ]
        }
      }
    ],
    "directoryPath": "data/boards/modern-middle-east/地区目录.json",
    "materialsPath": "data/boards/modern-middle-east/词条清单.json"
  },
  {
    "id": "modern-africa",
    "name": "非洲",
    "period": "现代",
    "maps": [
      {
        "name": "地区与周边",
        "path": "data/boards/modern-africa/非洲.svg",
        "geoReference": {
          "lon0": 16.5,
          "lat0": 1.3999999999999986,
          "kx": 11.427069167953364,
          "ky": 11.430481283422461,
          "cx": 605.0,
          "cy": 504.0,
          "width": 1210,
          "height": 1000,
          "mapFrame": [
            12,
            54,
            1186,
            900
          ]
        }
      }
    ],
    "directoryPath": "data/boards/modern-africa/地区目录.json",
    "materialsPath": "data/boards/modern-africa/词条清单.json"
  },
  {
    "id": "modern-mediterranean",
    "name": "地中海",
    "period": "现代",
    "maps": [
      {
        "name": "地区与周边",
        "path": "data/boards/modern-mediterranean/地中海.svg",
        "geoReference": {
          "lon0": 15.75,
          "lat0": 37.75,
          "kx": 23.52929292929293,
          "ky": 29.757940044515653,
          "cx": 625.0,
          "cy": 416.5,
          "width": 1250,
          "height": 825,
          "mapFrame": [
            12,
            54,
            1226,
            725
          ]
        }
      }
    ],
    "directoryPath": "data/boards/modern-mediterranean/地区目录.json",
    "materialsPath": "data/boards/modern-mediterranean/词条清单.json"
  },
  {
    "id": "modern-australia",
    "name": "澳大利亚",
    "period": "现代",
    "maps": [
      {
        "name": "地区与周边",
        "path": "data/boards/modern-australia/澳大利亚.svg",
        "geoReference": {
          "lon0": 142.0,
          "lat0": -27.0,
          "kx": 13.947289625789509,
          "ky": 15.65340909090909,
          "cx": 625.0,
          "cy": 416.5,
          "width": 1250,
          "height": 825,
          "mapFrame": [
            12,
            54,
            1226,
            725
          ]
        }
      }
    ],
    "directoryPath": "data/boards/modern-australia/地区目录.json",
    "materialsPath": "data/boards/modern-australia/词条清单.json"
  },
  {
    "id": "modern-new-zealand",
    "name": "新西兰",
    "period": "现代",
    "maps": [
      {
        "name": "地区与周边",
        "path": "data/boards/modern-new-zealand/新西兰.svg",
        "geoReference": {
          "lon0": 166.0,
          "lat0": -32.7,
          "kx": 17.04678091367146,
          "ky": 20.25735294117647,
          "cx": 449.0,
          "cy": 416.5,
          "width": 898,
          "height": 825,
          "mapFrame": [
            12,
            54,
            874,
            725
          ]
        }
      }
    ],
    "directoryPath": "data/boards/modern-new-zealand/地区目录.json",
    "materialsPath": "data/boards/modern-new-zealand/词条清单.json"
  },
  {
    "id": "modern-southeast-south-asia",
    "name": "东南亚及南亚",
    "period": "现代",
    "maps": [
      {
        "name": "地区与周边",
        "path": "data/boards/modern-southeast-south-asia/东南亚及南亚.svg",
        "geoReference": {
          "lon0": 100.25,
          "lat0": 13.5,
          "kx": 13.131760444586268,
          "ky": 13.504901960784313,
          "cx": 625.0,
          "cy": 416.5,
          "width": 1250,
          "height": 825,
          "mapFrame": [
            12,
            54,
            1226,
            725
          ]
        }
      }
    ],
    "directoryPath": "data/boards/modern-southeast-south-asia/地区目录.json",
    "materialsPath": "data/boards/modern-southeast-south-asia/词条清单.json"
  },
  {
    "id": "modern-latin-america",
    "name": "拉丁美洲",
    "period": "现代",
    "maps": [
      {
        "name": "地区与周边",
        "path": "data/boards/modern-latin-america/拉丁美洲.svg",
        "geoReference": {
          "lon0": -75.15,
          "lat0": -12.0,
          "kx": 9.292402206971154,
          "ky": 9.5,
          "cx": 498.0,
          "cy": 504.0,
          "width": 996,
          "height": 1000,
          "mapFrame": [
            12,
            54,
            972,
            900
          ]
        }
      }
    ],
    "directoryPath": "data/boards/modern-latin-america/地区目录.json",
    "materialsPath": "data/boards/modern-latin-america/词条清单.json"
  },
  {
    "id": "history-warring-china",
    "name": "中国战国",
    "period": "历史",
    "maps": [
      {
        "name": "约前350年 · 诸侯与主要城邑",
        "path": "data/boards/history-warring-china/约前350年_诸侯与主要城邑.svg"
      },
      {
        "name": "约前350年 · 战国与东亚周边",
        "path": "data/boards/history-warring-china/约前350年_战国与东亚周边.svg"
      }
    ],
    "directoryPath": "data/boards/history-warring-china/地区目录.json",
    "materialsPath": "data/boards/history-warring-china/词条清单.json",
    "year": "约前350年"
  },
  {
    "id": "history-han",
    "name": "西汉",
    "period": "历史",
    "maps": [
      {
        "name": "西汉 · 前195年 · 郡国与主要城邑",
        "path": "data/boards/history-han/西汉_前195年_郡国与主要城邑.svg"
      },
      {
        "name": "前195年 · 西汉与东亚周边",
        "path": "data/boards/history-han/前195年_西汉与东亚周边.svg"
      }
    ],
    "directoryPath": "data/boards/history-han/地区目录.json",
    "materialsPath": "data/boards/history-han/词条清单.json",
    "year": "前195年"
  },
  {
    "id": "history-three-kingdoms",
    "name": "三国",
    "period": "历史",
    "maps": [
      {
        "name": "三国 · 262年 · 三国州域与主要城邑",
        "path": "data/boards/history-three-kingdoms/三国_262年_三国州域与主要城邑.svg"
      },
      {
        "name": "262年 · 魏蜀吴与东亚周边",
        "path": "data/boards/history-three-kingdoms/262年_魏蜀吴与东亚周边.svg"
      }
    ],
    "directoryPath": "data/boards/history-three-kingdoms/地区目录.json",
    "materialsPath": "data/boards/history-three-kingdoms/词条清单.json",
    "year": "262年"
  },
  {
    "id": "history-tang",
    "name": "唐",
    "period": "历史",
    "maps": [
      {
        "name": "唐 · 742年 · 十五道与主要城邑",
        "path": "data/boards/history-tang/唐_742年_十五道与主要城邑.svg"
      },
      {
        "name": "742年 · 唐与周边诸国",
        "path": "data/boards/history-tang/742年_唐与周边诸国.svg"
      }
    ],
    "directoryPath": "data/boards/history-tang/地区目录.json",
    "materialsPath": "data/boards/history-tang/词条清单.json",
    "year": "742年"
  },
  {
    "id": "history-yuan",
    "name": "元",
    "period": "历史",
    "maps": [
      {
        "name": "元朝疆域与城市 · 约1294年",
        "path": "data/boards/history-yuan/元朝疆域与城市_约1294年.svg"
      },
      {
        "name": "元朝行省与主要城市 · 1330年",
        "path": "data/boards/history-yuan/元朝行省与主要城市_1330年.png"
      }
    ],
    "directoryPath": "data/boards/history-yuan/地区目录.json",
    "materialsPath": "data/boards/history-yuan/词条清单.json",
    "year": "约1294年、1330年"
  },
  {
    "id": "history-japan-sengoku",
    "name": "日本战国",
    "period": "历史",
    "maps": [
      {
        "name": "日本战国与东亚邻国 · 约1570年",
        "path": "data/boards/history-japan-sengoku/日本战国与东亚邻国_约1570年.svg"
      },
      {
        "name": "日本列岛城下町与大河 · 约1570年",
        "path": "data/boards/history-japan-sengoku/日本列岛城下町与大河_约1570年.svg"
      }
    ],
    "directoryPath": "data/boards/history-japan-sengoku/地区目录.json",
    "materialsPath": "data/boards/history-japan-sengoku/词条清单.json",
    "year": "约1570年"
  },
  {
    "id": "history-ming",
    "name": "明",
    "period": "历史",
    "maps": [
      {
        "name": "明代两京十三司 · 行政框架",
        "path": "data/boards/history-ming/明代两京十三司_行政框架.svg"
      },
      {
        "name": "明代周边形势 · 1580年",
        "path": "data/boards/history-ming/明代周边形势_1580年.svg"
      }
    ],
    "directoryPath": "data/boards/history-ming/地区目录.json",
    "materialsPath": "data/boards/history-ming/词条清单.json",
    "year": "明中后期、1580年"
  },
  {
    "id": "history-republic",
    "name": "民国",
    "period": "历史",
    "maps": [
      {
        "name": "民国省级行政区 · 1936年 · 主张口径",
        "path": "data/boards/history-republic/民国省级行政区_1936年_主张口径.svg"
      },
      {
        "name": "民国周边形势 · 1936年",
        "path": "data/boards/history-republic/民国周边形势_1936年.svg"
      }
    ],
    "directoryPath": "data/boards/history-republic/地区目录.json",
    "materialsPath": "data/boards/history-republic/词条清单.json",
    "year": "1936年"
  }
]];
export async function loadBoardDefinition(boardId, baseUrl, fetcher=fetch) {
  if(boardId==='standalone')return {id:boardId,name:'独立地图',period:'作者地图',activationRule:'folder',groups:[],places:[],materials:[],maps:[]};
  const board = BOARD_DEFINITIONS.find(item => item.id === boardId);
  if (!board) throw new Error('无法识别这个资料板块');
  if (board.id === JAPAN_BOARD_ID) return originalJapan;
  async function load(path) {
    const result = await fetcher(new URL(path, baseUrl));
    if (!result.ok) throw new Error('无法读取'+board.name+'资料包：'+result.status);
    const file = await result.json();
    if (file.boardId !== board.id) throw new Error(board.name+'资料文件的板块标识不一致');
    return file;
  }
  const [directory, library] = await Promise.all([load(board.directoryPath), load(board.materialsPath)]);
  const validMaterials = Array.isArray(library.materials) || (library.materials && typeof library.materials === 'object' && ['categories','regions','fragments','places','bindings'].some(key => Object.hasOwn(library.materials,key)));
  if (![directory.groups,directory.places].every(Array.isArray) || !validMaterials) throw new Error(board.name+'资料目录结构不完整');
  return {...board, activationRule:board.activationRule || directory.activationRule || 'folder', groups:directory.groups, places:directory.places, materials:library.materials};
}
