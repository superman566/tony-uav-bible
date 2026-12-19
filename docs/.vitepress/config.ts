import { defineConfig, type DefaultTheme } from 'vitepress'

// "AI" 大目录：AI YOLO 和 AI WildFire 并列，两个路径前缀共用同一个侧边栏
const aiSidebar: DefaultTheme.SidebarItem[] = [
	{
		text: 'AI YOLO',
		collapsed: false,
		items: [
			{ text: '简介', link: '/ai-yolo/intro' },
			{ text: '搭建深度学习开发环境', link: '/ai-yolo/dl-env-setup' },
			{
				text: '经典计算机视觉核心技术与算法',
				link: '/ai-yolo/classic-cv-algorithms',
			},
			{ text: '图像识别的数学基础', link: '/ai-yolo/math-basics' },
			{ text: '深度学习基础', link: '/ai-yolo/dl-basics' },
			{
				text: '训练与优化神经网络',
				link: '/ai-yolo/nn-training-optimization',
			},
			{
				text: 'PyTorch 手写数字识别实战',
				link: '/ai-yolo/pytorch-mnist',
			},
			{ text: '卷积神经网络（CNN）', link: '/ai-yolo/cnn-basics' },
			{
				text: '目标检测基础',
				link: '/ai-yolo/object-detection-basics',
			},
			{ text: 'YOLO 架构', link: '/ai-yolo/yolo-architecture' },
			{ text: '如何使用 YOLO', link: '/ai-yolo/yolo-usage' },
			{ text: 'Transformer', link: '/ai-yolo/transformer' },
		],
	},
	{
		text: 'AI WildFire',
		collapsed: false,
		items: [
			{ text: '简介', link: '/ai-wildfire/intro' },
			{ text: '加拿大森林火险系统（CFFDRS）', link: '/ai-wildfire/cffdrs' },
			{ text: '森林火灾预测的机器学习算法', link: '/ai-wildfire/ml-algorithms' },
			{ text: 'ML - LightGBM', link: '/ai-wildfire/lightgbm' },
			{ text: 'MVP 研发计划', link: '/ai-wildfire/mvp-plan' },
		],
	},
];

export default defineConfig({
	lang: 'zh-CN',
	title: 'Tony UAV Bible',
	description: 'Tony 的无人机学习笔记',

	base: '/tony-uav-bible/',

	themeConfig: {
		logo: '/logo.svg',
		nav: [
			{ text: '首页', link: '/' },
			{ text: '无人机', link: '/uav/intro' },
			{
				text: 'AI',
				items: [
					{ text: 'AI YOLO', link: '/ai-yolo/intro' },
					{ text: 'AI WildFire', link: '/ai-wildfire/intro' },
				],
			},
			{ text: 'ROS + PX4', link: '/ros-px4/px4-pixhawk-basics' },
		],

		sidebar: {
			'/uav/': [
				{
					text: '无人机基础',
					items: [{ text: '简介', link: '/uav/intro' }],
				},
			],
			'/ai-yolo/': aiSidebar,
			'/ai-wildfire/': aiSidebar,
			'/ros-px4/': [
				{
					text: 'ROS2 + PX4',
					collapsed: false,
					items: [
						{ text: 'PX4 与 Pixhawk 是什么', link: '/ros-px4/px4-pixhawk-basics' },
						{ text: 'ROS 2 基础', link: '/ros-px4/ros2-basics' },
						{ text: 'ROS 2 + PX4', link: '/ros-px4/ros2-px4-integration' },
					],
				},
			],
		},

		socialLinks: [
			{ icon: 'github', link: 'https://github.com/superman566/tony-uav-bible' },
		],

		footer: {
			message: '基于 VitePress 构建',
			copyright: 'Copyright © 2026 Tony He',
		},

		search: {
			provider: 'local',
		},

		outline: {
			label: '本页目录',
			level: [2, 4],
		},

		docFooter: {
			prev: '上一篇',
			next: '下一篇',
		},
	},
});
