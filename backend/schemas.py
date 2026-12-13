from pydantic import BaseModel , Field


class MessageRequest(BaseModel):
    message: str = Field(min_length = 1 )


class SessionResponse(BaseModel):
    session_id: str


class MessageResponse(BaseModel):
    session_id: str
    answer: str