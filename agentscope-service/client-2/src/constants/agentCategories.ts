export const AGENT_CATEGORIES = [
	'全部',
	'T5业务',
	'数据分析',
	'知识库治理',
	'合同审核',
	'通用',
	'其他',
] as const;

export type AgentCategoryFilter = (typeof AGENT_CATEGORIES)[number];
export type AgentCategory = Exclude<AgentCategoryFilter, '全部'>;

const STORED_CATEGORIES = AGENT_CATEGORIES.filter(
	(item): item is AgentCategory => item !== '全部',
);

export function isAgentCategory(value: string | null | undefined): value is AgentCategory {
	return !!value && (STORED_CATEGORIES as string[]).includes(value);
}

const CATEGORY_RULES: Array<[AgentCategory, string[]]> = [
	['T5业务', ['算法工程', '算法工程师', '分类算法', '回归算法', '聚类算法', '算法选型', '模型训练', '模型评估', '拓扑分析', '拓扑分析师', '拓扑模版', '拓扑模板', '拓扑沉淀', '拓扑转 skill', '项目交付', '交付工程师', '模型部署', '项目部署', '拓扑部署', '在线优化', '上线校验', '算子巡检', '巡检', '运维', '告警', '故障诊断', '健康检查']],
	['知识库治理', ['知识库', '知识治理', '知识库治理', '知识清洗', '文档治理', '知识检索', '知识入库']],
	['合同审核', ['合同', '条款', '法务审核', '合规审查', '风险条款']],
	['数据分析', ['数据分析师', '测点分析', '控制方案', '控制习惯', '报表', 'sql', 'excel', '可视化', '统计分析']],
	['通用', ['办公', '会议', '日程', '总结', '写作', '文案', '翻译', '研究', '调研', '咨询', '团队', '协作']],
];

export function classifyResource(text: string, tags: string[] = []): AgentCategory {
	const exact = tags.find(isAgentCategory);
	if (exact) return exact;
	const haystack = `${text} ${tags.join(' ')}`.toLowerCase();
	return CATEGORY_RULES.find(([, words]) => words.some((word) => haystack.includes(word)))?.[0] ?? '其他';
}
