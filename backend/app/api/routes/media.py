from __future__ import annotations

import os
import uuid

import boto3
from fastapi import APIRouter, HTTPException

from app.api.deps import CurrentUser
from app.core.config import settings
from app.schemas import MediaPresignRequest, MediaPresignResponse

router = APIRouter(prefix="/media", tags=["media"])

IMAGE_TYPES = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
}
VIDEO_TYPES = {
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
}

MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_VIDEO_BYTES = 50 * 1024 * 1024  # 50 MB


@router.post("/presign", response_model=MediaPresignResponse)
async def presign_media_upload(
    payload: MediaPresignRequest,
    current_user: CurrentUser,
) -> MediaPresignResponse:
    """Generate a short-lived S3 presigned PUT URL for chat images and <=60s videos."""
    if not settings.s3_bucket:
        raise HTTPException(
            status_code=503,
            detail="Media storage (S3_BUCKET) is not configured on this server.",
        )

    ct = payload.content_type.lower().strip()
    if ct in IMAGE_TYPES:
        message_type = "image"
        ext = IMAGE_TYPES[ct]
        if payload.size_bytes > MAX_IMAGE_BYTES:
            raise HTTPException(
                status_code=422, detail="Images must be 10 MB or smaller."
            )
    elif ct in VIDEO_TYPES:
        message_type = "video"
        ext = VIDEO_TYPES[ct]
        if payload.size_bytes > MAX_VIDEO_BYTES:
            raise HTTPException(
                status_code=422, detail="Videos must be 50 MB or smaller."
            )
        if payload.duration_sec is not None and payload.duration_sec > 60:
            raise HTTPException(
                status_code=422, detail="Videos must be 60 seconds or shorter."
            )
    else:
        raise HTTPException(
            status_code=422,
            detail="Unsupported media type. Allowed: JPEG, PNG, WebP, GIF, MP4, WebM, MOV.",
        )

    key = f"chat/{current_user.user_id}/{uuid.uuid4().hex}.{ext}"

    client_kwargs: dict[str, str] = {"region_name": settings.aws_region}
    if settings.aws_access_key_id and settings.aws_secret_access_key:
        client_kwargs["aws_access_key_id"] = settings.aws_access_key_id
        client_kwargs["aws_secret_access_key"] = settings.aws_secret_access_key

    s3 = boto3.client("s3", **client_kwargs)
    upload_url = s3.generate_presigned_url(
        ClientMethod="put_object",
        Params={
            "Bucket": settings.s3_bucket,
            "Key": key,
            "ContentType": ct,
        },
        ExpiresIn=300,
    )

    if settings.cloudfront_domain:
        domain = settings.cloudfront_domain.rstrip("/")
        if not domain.startswith("http"):
            domain = f"https://{domain}"
        media_url = f"{domain}/{key}"
    else:
        media_url = f"https://{settings.s3_bucket}.s3.{settings.aws_region}.amazonaws.com/{key}"

    return MediaPresignResponse(
        upload_url=upload_url,
        media_url=media_url,
        key=key,
        message_type=message_type,
    )
