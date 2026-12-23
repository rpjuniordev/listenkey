"""Bowed-strings separation with a BS-RoFormer model (inference only).

Demucs has no strings stem. This model was fine-tuned to pull violin, viola, cello and
string sections out of a full mix: https://huggingface.co/Jotapemj/bs-roformer-strings (MIT).
The network follows the BS-RoFormer of Music-Source-Separation-Training (MIT), reduced to
what this checkpoint uses, so the engine needs no extra package.
"""
from __future__ import annotations

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

REPO = "Jotapemj/bs-roformer-strings"
REVISION = "acef3d0b4af442b269bd818c3e311f1833988843"
CKPT = "bs_roformer_strings_viperx_v1.ckpt"

SR = 44100
CHUNK = 352800  # 8 s, the length used in training
N_FFT, HOP = 2048, 441
DIM, DEPTH, HEADS, DIM_HEAD = 512, 12, 8, 64
BANDS = (2,) * 24 + (4,) * 12 + (12,) * 8 + (24,) * 8 + (48,) * 8 + (128, 129)
BAND_DIMS = tuple(b * 4 for b in BANDS)  # stereo x (real, imaginary)


class RMSNorm(nn.Module):
    def __init__(self, dim):
        super().__init__()
        self.scale = dim ** 0.5
        self.gamma = nn.Parameter(torch.ones(dim))

    def forward(self, x):
        return F.normalize(x, dim=-1) * self.scale * self.gamma


class FeedForward(nn.Module):
    def __init__(self):
        super().__init__()
        self.net = nn.Sequential(RMSNorm(DIM), nn.Linear(DIM, DIM * 4), nn.GELU(), nn.Identity(),
                                 nn.Linear(DIM * 4, DIM))

    def forward(self, x):
        return self.net(x)


def rotate(x):
    """Rotary position embedding over the sequence axis of (batch, heads, n, dim)."""
    n, d = x.shape[-2:]
    freqs = 1.0 / 10000 ** (torch.arange(0, d, 2, device=x.device).float() / d)
    ang = torch.arange(n, device=x.device).float()[:, None] * freqs
    cos, sin = ang.cos(), ang.sin()
    a, b = x[..., 0::2], x[..., 1::2]
    return torch.stack((a * cos - b * sin, b * cos + a * sin), dim=-1).flatten(-2)


class Attention(nn.Module):
    def __init__(self):
        super().__init__()
        inner = HEADS * DIM_HEAD
        self.norm = RMSNorm(DIM)
        self.to_qkv = nn.Linear(DIM, inner * 3, bias=False)
        self.to_gates = nn.Linear(DIM, HEADS)
        self.to_out = nn.Sequential(nn.Linear(inner, DIM, bias=False))

    def forward(self, x):
        b, n, _ = x.shape
        x = self.norm(x)
        q, k, v = self.to_qkv(x).view(b, n, 3, HEADS, DIM_HEAD).permute(2, 0, 3, 1, 4)
        out = F.scaled_dot_product_attention(rotate(q), rotate(k), v)
        out = out * self.to_gates(x).transpose(1, 2).unsqueeze(-1).sigmoid()
        return self.to_out(out.transpose(1, 2).reshape(b, n, -1))


class Transformer(nn.Module):
    def __init__(self):
        super().__init__()
        self.layers = nn.ModuleList([nn.ModuleList([Attention(), FeedForward()])])

    def forward(self, x):
        for attn, ff in self.layers:
            x = attn(x) + x
            x = ff(x) + x
        return x


class BandSplit(nn.Module):
    def __init__(self):
        super().__init__()
        self.to_features = nn.ModuleList(
            nn.Sequential(RMSNorm(d), nn.Linear(d, DIM)) for d in BAND_DIMS)

    def forward(self, x):
        return torch.stack([f(p) for f, p in zip(self.to_features, x.split(BAND_DIMS, -1))], -2)


class MaskEstimator(nn.Module):
    def __init__(self):
        super().__init__()
        self.to_freqs = nn.ModuleList(
            nn.Sequential(nn.Sequential(nn.Linear(DIM, DIM * 4), nn.Tanh(),
                                        nn.Linear(DIM * 4, d * 2)), nn.GLU(-1))
            for d in BAND_DIMS)

    def forward(self, x):
        return torch.cat([f(p) for f, p in zip(self.to_freqs, x.unbind(-2))], -1)


class BSRoformer(nn.Module):
    def __init__(self):
        super().__init__()
        self.band_split = BandSplit()
        self.layers = nn.ModuleList(
            nn.ModuleList([Transformer(), Transformer()]) for _ in range(DEPTH))
        self.final_norm = RMSNorm(DIM)
        self.mask_estimators = nn.ModuleList([MaskEstimator()])

    def forward(self, audio):
        """(2, samples) -> the strings in it, same shape."""
        window = torch.hann_window(N_FFT)
        spec = torch.stft(audio, N_FFT, HOP, window=window, return_complex=True)  # s f t
        s, f, t = spec.shape
        # time, then frequency with the two channels interleaved, then real/imaginary
        x = torch.view_as_real(spec.permute(2, 1, 0).contiguous()).reshape(1, t, -1)
        x = self.band_split(x)[0]  # t bands dim
        for time_tf, freq_tf in self.layers:
            x = time_tf(x.transpose(0, 1)).transpose(0, 1)
            x = freq_tf(x)
        mask = self.mask_estimators[0](self.final_norm(x)).view(t, f, s, 2)
        out = spec * torch.view_as_complex(mask.contiguous()).permute(2, 1, 0)
        out[:, 0] = 0
        return torch.istft(out, N_FFT, HOP, window=window, length=audio.shape[-1])


def load_model():
    from huggingface_hub import hf_hub_download
    state = torch.load(hf_hub_download(REPO, CKPT, revision=REVISION), map_location="cpu",
                       weights_only=True)
    state = {k: v.float() for k, v in state.get("state_dict", state).items()
             if "rotary_embed" not in k}
    model = BSRoformer()
    model.load_state_dict(state)
    return model.eval()


def strings_in(audio: np.ndarray, model: BSRoformer) -> np.ndarray:
    """The bowed strings of a stereo excerpt of up to CHUNK samples, shape (samples, 2)."""
    x = torch.from_numpy(audio.T.copy())
    with torch.inference_mode():
        y = model(F.pad(x, (0, CHUNK - x.shape[1])))
    return y[:, :x.shape[1]].numpy().T
