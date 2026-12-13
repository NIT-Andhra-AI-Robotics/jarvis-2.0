from openai import AsyncOpenAI
from backend.config import MODEL, LLM_BASE_URL

class LLMClient:
    def __init__(self):
        self.client = AsyncOpenAI(base_url=LLM_BASE_URL , api_key = "ollama")
    async def generate(self, messages , tools):
        response = await  self.client.chat.completions.create(
            model=MODEL,
            messages=messages,
            tools=tools
        )
        return response.choices[0].message 
    
    async def close(self):
        await self.client.close()

