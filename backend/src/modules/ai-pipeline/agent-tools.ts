export interface AgentToolParam {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  description: string;
  required?: boolean;
  enum?: string[];
}

export interface AgentTool {
  name: string;
  description: string;
  parameters: Record<string, AgentToolParam>;
  riskLevel: 'low' | 'high';
  roles: Array<'screenwriter' | 'artist' | 'director'>;
}

const SCREENWRITER_TOOLS: AgentTool[] = [
  {
    name: 'updateScript',
    description: '修改剧本内容。提供修改说明，系统会自动应用修改。',
    parameters: {
      revisionPlan: { type: 'string', description: '修改计划的详细说明', required: true },
    },
    riskLevel: 'high',
    roles: ['screenwriter'],
  },
  {
    name: 'addCharacter',
    description: '添加一个新角色到项目中',
    parameters: {
      name: { type: 'string', description: '角色名称', required: true },
      type: { type: 'string', description: '角色类型', enum: ['主角', '配角', '龙套'], required: true },
      description: { type: 'string', description: '角色描述', required: true },
    },
    riskLevel: 'low',
    roles: ['screenwriter'],
  },
  {
    name: 'removeCharacter',
    description: '从项目中删除（归档）一个角色',
    parameters: {
      characterName: { type: 'string', description: '要删除的角色名称', required: true },
    },
    riskLevel: 'high',
    roles: ['screenwriter'],
  },
  {
    name: 'updateCharacterDescription',
    description: '修改角色的描述文本',
    parameters: {
      characterName: { type: 'string', description: '角色名称', required: true },
      newDescription: { type: 'string', description: '新的角色描述', required: true },
    },
    riskLevel: 'low',
    roles: ['screenwriter', 'artist'],
  },
  {
    name: 'addScene',
    description: '添加一个新场景',
    parameters: {
      name: { type: 'string', description: '场景名称', required: true },
      description: { type: 'string', description: '场景描述', required: true },
    },
    riskLevel: 'low',
    roles: ['screenwriter'],
  },
  {
    name: 'updateSceneDescription',
    description: '修改场景描述',
    parameters: {
      sceneName: { type: 'string', description: '场景名称', required: true },
      newDescription: { type: 'string', description: '新的场景描述', required: true },
    },
    riskLevel: 'low',
    roles: ['screenwriter', 'artist'],
  },
  {
    name: 'addProp',
    description: '添加一个新道具',
    parameters: {
      name: { type: 'string', description: '道具名称', required: true },
      description: { type: 'string', description: '道具描述', required: true },
      category: { type: 'string', description: '道具分类', enum: ['角色配饰', '场景道具', '共用道具'] },
    },
    riskLevel: 'low',
    roles: ['screenwriter'],
  },
  {
    name: 'updatePropDescription',
    description: '修改道具描述',
    parameters: {
      propName: { type: 'string', description: '道具名称', required: true },
      newDescription: { type: 'string', description: '新的道具描述', required: true },
    },
    riskLevel: 'low',
    roles: ['screenwriter', 'artist'],
  },
  {
    name: 'reStructurize',
    description: '重新结构化分析剧本，提取角色/场景/道具（会触发 Diff 预览流程）',
    parameters: {},
    riskLevel: 'high',
    roles: ['screenwriter'],
  },
  {
    name: 'confirmAndProceed',
    description: '确认当前阶段完成，进入下一步',
    parameters: {
      nextStep: { type: 'string', description: '下一步名称', enum: ['step2', 'step3', 'step4'] },
    },
    riskLevel: 'high',
    roles: ['screenwriter', 'director'],
  },
];

const ARTIST_TOOLS: AgentTool[] = [
  {
    name: 'updateAppearanceDescription',
    description: '修改角色外观/造型的描述',
    parameters: {
      characterName: { type: 'string', description: '角色名称', required: true },
      appearanceName: { type: 'string', description: '造型名称（如"基础形象"）' },
      newDescription: { type: 'string', description: '新的外观描述', required: true },
    },
    riskLevel: 'low',
    roles: ['artist'],
  },
  {
    name: 'regenerateImage',
    description: '重新生成某个资产的图片',
    parameters: {
      assetType: { type: 'string', description: '资产类型', enum: ['character-appearance', 'scene', 'prop'], required: true },
      assetName: { type: 'string', description: '资产名称（角色名/场景名/道具名）', required: true },
      imageModel: { type: 'string', description: '生图模型', enum: ['gpt-image-2', 'doubao', 'gemini', 'midjourney'] },
      customPrompt: { type: 'string', description: '自定义 prompt（可选）' },
    },
    riskLevel: 'low',
    roles: ['artist'],
  },
  {
    name: 'regenerateBatch',
    description: '批量重新生成多个资产的图片',
    parameters: {
      assetType: { type: 'string', description: '资产类型', enum: ['character-appearance', 'scene', 'prop'], required: true },
      filter: { type: 'string', description: '过滤条件描述（如"所有室外场景"、"所有主角"）', required: true },
    },
    riskLevel: 'high',
    roles: ['artist'],
  },
  {
    name: 'switchImageModel',
    description: '切换某个资产的生图模型并重新生成',
    parameters: {
      assetType: { type: 'string', description: '资产类型', required: true },
      assetName: { type: 'string', description: '资产名称', required: true },
      newModel: { type: 'string', description: '新模型', enum: ['gpt-image-2', 'doubao', 'gemini', 'midjourney'], required: true },
    },
    riskLevel: 'low',
    roles: ['artist'],
  },
  {
    name: 'updatePropCategory',
    description: '修改道具分类',
    parameters: {
      propName: { type: 'string', description: '道具名称', required: true },
      newCategory: { type: 'string', description: '新分类', enum: ['角色配饰', '场景道具', '共用道具'], required: true },
    },
    riskLevel: 'low',
    roles: ['artist'],
  },
  {
    name: 'linkPropToCharacters',
    description: '修改道具关联的角色',
    parameters: {
      propName: { type: 'string', description: '道具名称', required: true },
      characterNames: { type: 'array', description: '关联的角色名称列表', required: true },
    },
    riskLevel: 'low',
    roles: ['artist'],
  },
  {
    name: 'updateSceneConditions',
    description: '修改场景的时间/天气/人群条件',
    parameters: {
      sceneName: { type: 'string', description: '场景名称', required: true },
      timeOfDay: { type: 'string', description: '时间（日/夜/晨/昏等）' },
      weather: { type: 'string', description: '天气' },
      crowdLevel: { type: 'string', description: '人群密度' },
    },
    riskLevel: 'low',
    roles: ['artist'],
  },
  {
    name: 'adjustVisualStyle',
    description: '调整项目的视觉风格',
    parameters: {
      newStyleId: { type: 'string', description: '新的风格 ID', required: true },
    },
    riskLevel: 'high',
    roles: ['artist'],
  },
];

const DIRECTOR_TOOLS: AgentTool[] = [
  {
    name: 'updateShotDescription',
    description: '修改分镜画面描述',
    parameters: {
      shotLabel: { type: 'string', description: '分镜编号（如 S01-C01-A）', required: true },
      newDescription: { type: 'string', description: '新的画面描述', required: true },
    },
    riskLevel: 'low',
    roles: ['director'],
  },
  {
    name: 'regenerateShotImage',
    description: '重新生成分镜图',
    parameters: {
      shotLabel: { type: 'string', description: '分镜编号', required: true },
      imageModel: { type: 'string', description: '生图模型' },
    },
    riskLevel: 'low',
    roles: ['director'],
  },
  {
    name: 'adjustShotCamera',
    description: '调整分镜的镜头参数',
    parameters: {
      shotLabel: { type: 'string', description: '分镜编号', required: true },
      shotType: { type: 'string', description: '景别', enum: ['特写', '近景', '中景', '全景', '远景', '俯拍', '仰拍'] },
      cameraMovement: { type: 'string', description: '运镜', enum: ['固定', '推进', '拉远', '左摇', '右摇', '跟踪', '环绕', '手持'] },
    },
    riskLevel: 'low',
    roles: ['director'],
  },
  {
    name: 'reorderShots',
    description: '重排分镜顺序',
    parameters: {
      shotLabels: { type: 'array', description: '新顺序的分镜编号列表', required: true },
    },
    riskLevel: 'high',
    roles: ['director'],
  },
  {
    name: 'splitShot',
    description: '将一个镜头拆分为两个',
    parameters: {
      shotLabel: { type: 'string', description: '要拆分的分镜编号', required: true },
      splitPoint: { type: 'string', description: '拆分点描述', required: true },
    },
    riskLevel: 'low',
    roles: ['director'],
  },
  {
    name: 'mergeShots',
    description: '合并多个镜头为一个',
    parameters: {
      shotLabels: { type: 'array', description: '要合并的分镜编号列表', required: true },
    },
    riskLevel: 'high',
    roles: ['director'],
  },
];

export const ALL_TOOLS = [...SCREENWRITER_TOOLS, ...ARTIST_TOOLS, ...DIRECTOR_TOOLS];

export function getToolsForRole(role: 'screenwriter' | 'artist' | 'director'): AgentTool[] {
  return ALL_TOOLS.filter(t => t.roles.includes(role));
}

export function getToolByName(name: string): AgentTool | undefined {
  return ALL_TOOLS.find(t => t.name === name);
}

export function toolsToOpenAIFormat(tools: AgentTool[]): any[] {
  return tools.map(t => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: {
        type: 'object',
        properties: Object.fromEntries(
          Object.entries(t.parameters).map(([key, param]) => [
            key,
            {
              type: param.type,
              description: param.description,
              ...(param.enum ? { enum: param.enum } : {}),
            },
          ]),
        ),
        required: Object.entries(t.parameters)
          .filter(([, p]) => p.required)
          .map(([k]) => k),
      },
    },
  }));
}

export function toolsToPromptFormat(tools: AgentTool[]): string {
  const lines = tools.map(t => {
    const params = Object.entries(t.parameters)
      .map(([k, p]) => `  - ${k} (${p.type}${p.required ? ', 必填' : ''}): ${p.description}${p.enum ? ` [可选值: ${p.enum.join('/')}]` : ''}`)
      .join('\n');
    return `### ${t.name}\n${t.description}\n参数:\n${params || '  (无参数)'}`;
  });
  return lines.join('\n\n');
}
