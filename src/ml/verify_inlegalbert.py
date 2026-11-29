"""Verify offline loading and inference of law-ai/InLegalBERT."""

import time
from pathlib import Path
import torch
from transformers import AutoModel, AutoTokenizer


def main() -> None:
    model_dir = Path(__file__).resolve().parents[2] / "models" / "inlegalbert"
    if not model_dir.exists():
        raise FileNotFoundError(f"Model directory not found: {model_dir}")

    start_time = time.perf_counter()
    tokenizer = AutoTokenizer.from_pretrained(str(model_dir), local_files_only=True)
    model = AutoModel.from_pretrained(str(model_dir), local_files_only=True)
    model.eval()
    load_time = time.perf_counter() - start_time

    sample_text = (
        "Bail petition under Section 439 CrPC for undertrial prisoner in judicial custody "
        "for 74 days at District & Sessions Court Khordha, Bhubaneswar; sole caregiver of minor child."
    )
    inputs = tokenizer(
        sample_text,
        return_tensors="pt",
        truncation=True,
        max_length=512,
        padding=True,
    )

    with torch.no_grad():
        outputs = model(**inputs)
        # Mean pooling over attention mask for 768-d sentence embedding
        attention_mask = inputs["attention_mask"].unsqueeze(-1).expand(outputs.last_hidden_state.size()).float()
        sum_embeddings = torch.sum(outputs.last_hidden_state * attention_mask, dim=1)
        sum_mask = torch.clamp(attention_mask.sum(dim=1), min=1e-9)
        embedding = sum_embeddings / sum_mask

    print(f"Model loaded from: {model_dir}")
    print(f"Load time: {load_time:.2f}s")
    print(f"Embedding tensor shape: {list(embedding.shape)}")
    print(f"Sample embedding norm: {embedding.norm().item():.4f}")


if __name__ == "__main__":
    main()
