import type { Project, AIMessage } from "@/types/project";

export const MOCK_PROJECT: Project = {
  id: "proj-001",
  name: "涉阵法春",
  status: "storyboard_ready",
  currentStep: 3,
  settings: {
    visualStyle: "3d-realistic",
    aspectRatio: "9:16",
    episodeDuration: "1min",
    episodeCount: 10,
  },
  scriptSummary: {
    protagonists: "林玄、苏冰",
    storyType: "仙侠",
    synopsis:
      "天都城中的万灵阁弟子林玄在仙门除名后意外觉醒远古阵法血脉，与冰属性剑修苏冰结成搭档，在各大仙门的阴谋与追杀中逆袭崛起，揭露隐藏在仙门背后的惊天秘密。",
    background:
      "天都繁华大城落幕，S1大百商家、腐朽的百大仙门制度让林玄从深渊走来,在这个以实力说话的修仙世界中杀出一条血路。",
    setting:
      "大都市异灵大城满溢，百大仙门割据治理却腐败透顶，社会弱肉强食。主角在底层夹缝中寻找突破口，揭露仙门黑暗面的过程中逐渐成长。",
  },
  characters: [
    {
      id: "char-1",
      name: "林玄",
      type: "主角",
      description:
        "20岁品质特异师，被宗门不公对待后回乡，从深陷沉沦的迷茫中，到以命搏生机、情感反噬大道的逆袭修仙者。",
      voiceConfig: {
        type: "public",
        voiceId: "voice-sunshine-boy",
        voiceName: "阳光少年",
        gender: "男",
        tags: ["少年", "阳光"],
      },
      appearances: [
        {
          id: "app-1-1",
          name: "林玄-默认形象",
          type: "基础形象",
          description:
            "3D真实风格，20岁少年，修长身型较高且早白的体态。面部削瘦,剑眉星目...穿着一身洗得发白的灰蓝色布衣长袍。",
          imageUrl: "/mock/char-linxuan-default.jpg",
          referenceImages: [],
          episodeIds: ["ep-1", "ep-2", "ep-3", "ep-4", "ep-5"],
          status: "completed",
        },
        {
          id: "app-1-2",
          name: "林玄-天都灵境期-帝衣法型",
          type: "造型变体",
          description: "觉醒阵法血脉后的形态，眼中流转金色阵纹，周身环绕淡金光芒。",
          imageUrl: "/mock/char-linxuan-awakened.jpg",
          referenceImages: [],
          episodeIds: ["ep-6", "ep-7", "ep-8"],
          status: "completed",
        },
        {
          id: "app-1-3",
          name: "林玄-战斗态",
          type: "造型变体",
          description: "激烈战斗中的姿态，衣袂飞扬，手中凝聚阵法光芒。",
          imageUrl: null,
          referenceImages: [],
          episodeIds: ["ep-9", "ep-10"],
          status: "pending",
        },
      ],
    },
    {
      id: "char-2",
      name: "苏冰",
      type: "主角",
      description:
        "25岁青古镇灵泉镇客栈老板女，没有创始强族乡守望者，试图以一己之力守护小镇安全。习惯独来独往体魄精瘦。",
      voiceConfig: {
        type: "public",
        voiceId: "voice-cool-girl",
        voiceName: "文艺小姐",
        gender: "女",
        tags: ["青年", "冷静"],
      },
      appearances: [
        {
          id: "app-2-1",
          name: "苏冰-默认形象",
          type: "基础形象",
          description: "青色长衣女剑客，气质冷冽，手持冰蓝色长剑。",
          imageUrl: "/mock/char-subing-default.jpg",
          referenceImages: [],
          episodeIds: ["ep-2", "ep-3", "ep-4", "ep-5", "ep-6"],
          status: "completed",
        },
      ],
    },
    {
      id: "char-3",
      name: "赵管事",
      type: "配角",
      description: "40多岁大叔万灵阁管家，精明刻薄却对主角暗中有善意。",
      voiceConfig: null,
      appearances: [
        {
          id: "app-3-1",
          name: "赵管事-默认形象",
          type: "基础形象",
          description: "中年男子，圆脸微胖，穿着紫色管事服饰，手持伞具。",
          imageUrl: "/mock/char-zhao-default.jpg",
          referenceImages: [],
          episodeIds: ["ep-1", "ep-2"],
          status: "completed",
        },
      ],
    },
  ],
  scenes: [
    {
      id: "scene-1",
      name: "天都万灵阁下百年祭",
      description: "天都大城中心的巨大阁楼建筑群，承高耸博大的仙门建筑。",
      episodeIds: ["ep-1", "ep-2"],
      assets: [
        {
          id: "sa-1-1",
          name: "天都万灵阁_全景",
          imageUrl: "/mock/scene-wanling-wide.jpg",
          episodeIds: ["ep-1"],
          status: "completed",
        },
        {
          id: "sa-1-2",
          name: "天都万灵阁_内部",
          imageUrl: "/mock/scene-wanling-inside.jpg",
          episodeIds: ["ep-2"],
          status: "completed",
        },
      ],
    },
    {
      id: "scene-2",
      name: "青石镇药铺",
      description: "偏远小镇上的老旧药铺，木质结构，陈设简朴。",
      episodeIds: ["ep-3", "ep-4"],
      assets: [
        {
          id: "sa-2-1",
          name: "青石镇药铺_外景",
          imageUrl: "/mock/scene-pharmacy.jpg",
          episodeIds: ["ep-3"],
          status: "completed",
        },
      ],
    },
  ],
  locations: [],
  props: [
    {
      id: "prop-1",
      name: "乾坤壶",
      description: "林玄在天都流浪时的家当，看起来普通实则蕴含阵法印记。",
      episodeIds: ["ep-1", "ep-2", "ep-3"],
      assets: [
        {
          id: "pa-1-1",
          name: "乾坤壶_完整态",
          imageUrl: "/mock/prop-qiankun.jpg",
          episodeIds: ["ep-1", "ep-2", "ep-3"],
          status: "completed",
        },
      ],
    },
    {
      id: "prop-2",
      name: "传说陈符玉简",
      description: "记载远古阵法秘要的玉简，是证阵门的传承信物。",
      episodeIds: ["ep-5", "ep-6"],
      assets: [
        {
          id: "pa-2-1",
          name: "传说陈符玉简_发光态",
          imageUrl: null,
          episodeIds: ["ep-5", "ep-6"],
          status: "pending",
        },
      ],
    },
  ],
  episodes: [
    {
      id: "ep-1",
      number: 1,
      title: "天都幻梦",
      characters: ["char-1", "char-3"],
      scenes: ["scene-1"],
      props: ["prop-1"],
      scriptContent: `第1集：天都幻梦

【天都万灵阁下 百靈祭 外 夜晚】

[幕景描述：月光如洗，万灵阁的塔尖在夜空中闪烁微光。广场上灯火通明,空气中弥漫着节日般的热闹气息。]

（全景描写：从空中俯瞰整个万灵阁广场，摄影机缓慢下降。）

△ 林玄（少年穿着）从人群中穿过，形色匆忙。
△ 他的目光望着一把悬浮在高台上的发光法器。

赵管事：林玄，你连门阶了十年仙令合约，这新来的外门弟子，一大堆你负责的门界事，一波进贡花不了的账。

林玄：（沉默低头）是，赵管事。

△ 林玄转身，拳头在袖中攥紧。

林玄（内心）：十年来都滴水不漏，该来的早晚得来...`,
      storyboard: [
        {
          id: "shot-1-1",
          order: 1,
          description: "月光下万灵阁全景，摄影机从高空缓缓下降俯瞰广场灯火",
          characterIds: [],
          sceneId: "scene-1",
          shotType: "远景",
          cameraMovement: "推进",
          colorMood: "冷调",
          duration: 4,
          dialogue: null,
          narration: null,
          soundEffects: ["风声", "远处人群嘈杂"],
          bgmNote: "悠远空灵，带神秘感",
          transition: "淡入淡出",
          imageUrl: "/mock/shot-1-1.jpg",
          videoUrl: null,
          status: "completed",
        },
        {
          id: "shot-1-2",
          order: 2,
          description: "林玄从人群中穿过，形色匆忙，低头快步走",
          characterIds: ["char-1"],
          sceneId: "scene-1",
          shotType: "中景",
          cameraMovement: "跟踪",
          colorMood: "暖调",
          duration: 3,
          dialogue: null,
          narration: null,
          soundEffects: ["脚步声", "人群交谈"],
          bgmNote: "紧凑节奏渐入",
          transition: "硬切",
          imageUrl: "/mock/shot-1-2.jpg",
          videoUrl: null,
          status: "completed",
        },
        {
          id: "shot-1-3",
          order: 3,
          description: "赵管事拦住林玄，居高临下说话",
          characterIds: ["char-1", "char-3"],
          sceneId: "scene-1",
          shotType: "近景",
          cameraMovement: "固定",
          colorMood: "暗调",
          duration: 5,
          dialogue: "林玄，你连门阶了十年仙令合约...",
          narration: null,
          soundEffects: [],
          bgmNote: "压抑低沉",
          transition: "硬切",
          imageUrl: "/mock/shot-1-3.jpg",
          videoUrl: null,
          status: "generating",
        },
        {
          id: "shot-1-4",
          order: 4,
          description: "林玄低头沉默，特写拳头在袖中攥紧",
          characterIds: ["char-1"],
          sceneId: "scene-1",
          shotType: "特写",
          cameraMovement: "固定",
          colorMood: "暗调",
          duration: 3,
          dialogue: null,
          narration: "十年来都滴水不漏，该来的早晚得来...",
          soundEffects: ["心跳声"],
          bgmNote: "情绪积蓄",
          transition: "硬切",
          imageUrl: null,
          videoUrl: null,
          status: "pending",
        },
      ],
      videoUrl: null,
      duration: 0,
      status: "generating",
    },
    {
      id: "ep-2",
      number: 2,
      title: "灵阵尽头",
      characters: ["char-1", "char-2", "char-3"],
      scenes: ["scene-1", "scene-2"],
      props: ["prop-1"],
      scriptContent: "第2集：灵阵尽头\n\n（剧本内容...）",
      storyboard: [],
      videoUrl: null,
      duration: 0,
      status: "pending",
    },
  ],
  createdAt: "2024-01-15T10:00:00Z",
  updatedAt: "2024-01-15T12:30:00Z",
};

export const MOCK_AI_MESSAGES: AIMessage[] = [
  {
    id: "msg-1",
    role: "美术",
    name: "视觉总监陈墨",
    content: "林玄以点为基反映灵魂的黑暗境遇，需要一个让人定的是安处。我们采用极具生机勃勃的青绿色调达金属般剧阵光效果和沉稳熟厚来力。",
    timestamp: "2024-01-15T10:01:00Z",
  },
  {
    id: "msg-2",
    role: "美术",
    name: "视觉总监陈墨",
    content: "道具和阵法的视觉应安全感不是太太传统，大都的设定要求本身和神奇的融入了来得不日仰地。在青石鎮的场景要凸出朴实庄然长的有机人情地。",
    timestamp: "2024-01-15T10:02:00Z",
  },
  {
    id: "msg-3",
    role: "导演",
    name: "导演James",
    content: "开始分集吧！",
    timestamp: "2024-01-15T10:03:00Z",
  },
  {
    id: "msg-4",
    role: "导演",
    name: "导演James",
    content: "这部剧本原来已达有了较完美的10集架构分节，并且每一集的内容量都非常严守节奏规律，单集字数都在330到420字左右，效果出色的作品及作者所出。",
    timestamp: "2024-01-15T10:04:00Z",
  },
  {
    id: "msg-5",
    role: "导演",
    name: "导演James",
    content: "作为导演，我看在态部的定创意节奏，以故事引者在外分集创记上编写，编辑到过流程最终结果和核心表达完备确保精准。在最后10集的约分，还结保证每集的叙事构造度完善。",
    timestamp: "2024-01-15T10:05:00Z",
  },
  {
    id: "msg-6",
    role: "导演",
    name: "导演James",
    content: "在制作流程式好，转特别注意了将原始剧本的段落架构和镜头风格意转化为了标准格式的场景风格和动作推导，以确保每在档格外的程度可达超出视觉达美达发挥创作团队。",
    timestamp: "2024-01-15T10:06:00Z",
  },
];
