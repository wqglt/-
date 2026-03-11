const cloud = require('wx-server-sdk')
const axios = require('axios')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

exports.main = async (event, context) => {
  const { fileID } = event;
  if (!fileID) return { error: '未提供现场照片' };

  try {
    const fileList = [fileID];
    const result = await cloud.getTempFileURL({ fileList });
    const imageUrl = result.fileList[0].tempFileURL;

    // 👇 只有这里需要修改 👇
    const API_KEY = 'sk-9420014fc6d0467c8aeb3a872ab9ecf2';
    // 👆 注意：千万不要删掉前后的英文单引号 👆

    const url = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';

    const payload = {
      model: "qwen-vl-plus",
      input: {
        messages: [
          {
            role: "system",
            content: [
              { text: "你现在是“智安说”系统内置的资深EHS管理专家。请分析提供的现场照片，揪出安全隐患。请务必只输出一个合法的 JSON 字符串，不要包含任何 markdown 标记，直接返回：\n{\n\"level\": \"重大\" 或 \"一般\",\n\"category\": \"人\" 或 \"机\" 或 \"物\" 或 \"环\" 或 \"管\",\n\"description\": \"用精炼专业的工业安全术语描述事实及潜在后果（限50字内）。\"\n}" }
            ]
          },
          {
            role: "user",
            content: [
              { image: imageUrl },
              { text: "请分析这张现场照片的隐患。" }
            ]
          }
        ]
      },
      parameters: {}
    };

    const response = await axios.post(url, payload, {
      headers: {
        'Authorization': `Bearer ${API_KEY}`,
        'Content-Type': 'application/json'
      }
    });

    let aiText = response.data.output.choices[0].message.content[0].text;
    aiText = aiText.replace(/```json/g, '').replace(/```/g, '').trim();
    const aiData = JSON.parse(aiText);

    return { success: true, data: aiData };

  } catch (err) {
    console.error("AI 分析异常:", err);
    return { error: 'AI 识别失败，大模型服务异常' };
  }
}