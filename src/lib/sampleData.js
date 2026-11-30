// 示例资料:模拟外业与内业来源数据
// 1) 竣工测绘报告 —— 楼栋外轮廓、层高、墙体中心线
// 2) 楼盘表 —— 户室编号与用途
// 3) 界址点草图 —— 房间名称/位置提示、点位与相邻关系

export const sampleSurvey = {
  type: '竣工测绘报告',
  buildingName: '朝阳路18号院3号楼',
  surveyNo: 'JG-2026-0381',
  origin: [39512000.0, 3456000.0], // 测量坐标原点(楼西南角)
  outline: [[0, 0], [30, 0], [30, 14], [0, 14]],
  floorCount: 6,
  floorHeight: 3.0,
  apportionNote: '楼梯间、电梯井、走道等共有部位建筑面积,按本层各户套内建筑面积比例分摊至各户。',
  // 墙体中心线(局部坐标,m)
  walls: [
    { a: [0, 0], b: [30, 0], kind: 'outer' },
    { a: [30, 0], b: [30, 14], kind: 'outer' },
    { a: [30, 14], b: [0, 14], kind: 'outer' },
    { a: [0, 14], b: [0, 0], kind: 'outer' },
    { a: [2, 6], b: [28, 6], kind: 'inner' },       // 走道南墙
    { a: [2, 7.6], b: [28, 7.6], kind: 'inner' },   // 走道北墙
    { a: [0, 6], b: [2, 6], kind: 'inner' },        // 走道南墙西延
    { a: [28, 6], b: [30, 6], kind: 'inner' },      // 走道南墙东延
    { a: [0, 7.6], b: [2, 7.6], kind: 'inner' },    // 走道北墙西延
    { a: [28, 7.6], b: [30, 7.6], kind: 'inner' },  // 走道北墙东延
    { a: [13, 7.6], b: [13, 14], kind: 'party' },   // 北排户界/核心筒西墙
    { a: [17, 7.6], b: [17, 14], kind: 'party' },   // 核心筒东墙
    { a: [13, 0], b: [13, 6], kind: 'party' },      // 南排户界
    { a: [13, 9], b: [17, 9], kind: 'inner' },      // 楼梯间/电梯井分界
  ],
};

export const sampleBuildingTableCSV = `户室编号,楼层,用途
3-101,1,商业
3-102,1,商业
3-103,1,商业
3-104,1,商业
3-201,2,住宅
3-202,2,住宅
3-203,2,住宅
3-204,2,住宅
3-301,3,住宅
3-302,3,住宅
3-303,3,住宅
3-304,3,住宅
3-401,4,住宅
3-402,4,住宅
3-403,4,住宅
3-404,4,住宅
3-501,5,住宅
3-502,5,住宅
3-503,5,住宅
3-504,5,住宅
3-601,6,住宅
3-602,6,住宅
3-603,6,住宅
3-604,6,住宅`;

// 草图:现场照片量测转绘,房间名称提示 + 界址点点位与相邻关系(局部坐标)
export const sampleSketch = {
  type: '界址点草图',
  rooms: [
    { role: 'unit', name: '南西户', hint: [7, 3] },
    { role: 'unit', name: '南东户', hint: [20, 3] },
    { role: 'unit', name: '北西户', hint: [7, 10.8] },
    { role: 'unit', name: '北东户', hint: [22, 10.8] },
    { role: 'common', name: '走道', hint: [15, 6.8] },
    { role: 'common', name: '楼梯间', hint: [15, 11.5] },
    { role: 'common', name: '电梯井', hint: [15, 8.3] },
  ],
  // 草图上刺的界址点(示意),adj 为相邻点下标 —— 用于校核自动落点的相邻关系
  points: [
    { hint: [0, 0], adj: [1, 4] },
    { hint: [13, 0], adj: [0, 2, 5] },
    { hint: [30, 0], adj: [1, 3] },
    { hint: [30, 14], adj: [2, 6] },
    { hint: [0, 14], adj: [0] },
    { hint: [13, 6], adj: [1, 7] },
    { hint: [17, 14], adj: [3, 7] },
    { hint: [17, 7.6], adj: [6, 5] },
  ],
};

export function parseBuildingTableCSV(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const cells = lines[i].split(/[,,\t]/).map((c) => c.trim());
    if (i === 0 && /户室|编号|code/i.test(cells[0])) continue;
    if (cells.length < 3) continue;
    rows.push({ code: cells[0], floor: parseInt(cells[1], 10), usage: cells[2] });
  }
  return rows;
}
