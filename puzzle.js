export async function captureCrop(video, cropRect, containerRect) {
  const canvas = document.createElement('canvas');
  canvas.width = cropRect.w;
  canvas.height = cropRect.h;
  const ctx = canvas.getContext('2d');
  
  // Note: video is flipped horizontally via CSS, so we need to flip the capture X coordinate.
  // We want to capture exactly what the user sees in the crop rect.
  // containerRect = the size of the camera container on screen.
  // video.videoWidth = actual video pixels.
  
  const scaleX = video.videoWidth / containerRect.width;
  const scaleY = video.videoHeight / containerRect.height;
  
  // Since the video is mirrored on screen, the cropRect.x on screen corresponds to
  // (containerRect.width - cropRect.x - cropRect.w) on the unmirrored video frame.
  const unmirroredX = containerRect.width - cropRect.x - cropRect.w;
  
  const sx = unmirroredX * scaleX;
  const sy = cropRect.y * scaleY;
  const sw = cropRect.w * scaleX;
  const sh = cropRect.h * scaleY;

  ctx.translate(canvas.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  
  const img = new Image();
  img.src = canvas.toDataURL('image/jpeg');
  await new Promise(r => img.onload = r);
  return img;
}

export class Puzzle {
  constructor(canvas, image, gridSize, color, onSolved) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.image = image;
    this.grid = gridSize;
    this.color = color;
    this.onSolved = onSolved;
    
    const wrapper = canvas.parentElement;
    const wrRect = wrapper.getBoundingClientRect();
    const aspect = image.width / image.height;
    
    // Calculate best fit size within the wrapper (with 20px padding)
    let w = wrRect.width - 40;
    let h = wrRect.height - 40;
    
    if (w / h > aspect) {
      w = h * aspect;
    } else {
      h = w / aspect;
    }
    
    this.width = w || 400;
    this.height = h || 300;
    canvas.width = this.width;
    canvas.height = this.height;
    canvas.style.width = this.width + 'px';
    canvas.style.height = this.height + 'px';
    
    this.tw = this.width / this.grid;
    this.th = this.height / this.grid;
    
    this.pieces = [];
    this.selected = null;
    this.cursor = null;
    this.solved = false;
    this.placedCount = 0;
    this.prevGesture = 'none';

    this.initPieces();
  }

  initPieces() {
    for (let y = 0; y < this.grid; y++) {
      for (let x = 0; x < this.grid; x++) {
        const id = y * this.grid + x;
        this.pieces.push({
          id,
          tx: x, ty: y,       // Target grid
          cx: x, cy: y,       // Current grid
          ox: x * this.tw, oy: y * this.th, // On-screen pos
          locked: false
        });
      }
    }
    this.shuffle();
  }

  shuffle() {
    for (let i = 0; i < 50; i++) {
      const a = Math.floor(Math.random() * this.pieces.length);
      const b = Math.floor(Math.random() * this.pieces.length);
      
      const tempX = this.pieces[a].cx;
      const tempY = this.pieces[a].cy;
      this.pieces[a].cx = this.pieces[b].cx;
      this.pieces[a].cy = this.pieces[b].cy;
      this.pieces[b].cx = tempX;
      this.pieces[b].cy = tempY;
    }
    // Update visual positions
    this.pieces.forEach(p => {
      p.ox = p.cx * this.tw;
      p.oy = p.cy * this.th;
      if (p.cx === p.tx && p.cy === p.ty) p.locked = true;
      else p.locked = false;
    });
    this.updateProgress();
    this.draw();
  }

  handleGesture(x, y, gesture) {
    if (this.solved) return;
    this.cursor = { x, y };
    
    // Find piece under cursor
    let hoverPiece = null;
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      if (x > p.ox && x < p.ox + this.tw && y > p.oy && y < p.oy + this.th) {
        hoverPiece = p;
        break;
      }
    }

    if (gesture === 'pinch') {
      if (!this.selected && hoverPiece && !hoverPiece.locked) {
        this.selected = hoverPiece;
        // Bring to front
        this.pieces = this.pieces.filter(p => p !== hoverPiece);
        this.pieces.push(hoverPiece);
      }
      if (this.selected) {
        this.selected.ox = x - this.tw / 2;
        this.selected.oy = y - this.th / 2;
      }
    } else if (gesture === 'fist' || gesture === 'twofinger') {
      // Swap gesture: if we were previously pinching a piece and then make a fist, swap it with the hovered cell
      if (this.selected && this.prevGesture === 'pinch') {
        const tGridX = Math.floor(x / this.tw);
        const tGridY = Math.floor(y / this.th);
        
        // Find piece currently at that grid cell
        const swapPiece = this.pieces.find(p => p.cx === tGridX && p.cy === tGridY && p !== this.selected);
        
        if (swapPiece && !swapPiece.locked) {
          // Swap grid positions
          swapPiece.cx = this.selected.cx;
          swapPiece.cy = this.selected.cy;
          swapPiece.ox = swapPiece.cx * this.tw;
          swapPiece.oy = swapPiece.cy * this.th;
          
          if (swapPiece.cx === swapPiece.tx && swapPiece.cy === swapPiece.ty) {
            swapPiece.locked = true;
          }
          
          this.selected.cx = tGridX;
          this.selected.cy = tGridY;
        }
        
        this.snapSelected();
        this.selected = null;
      }
    } else {
      // Released pinch
      if (this.selected) {
        this.snapSelected();
        this.selected = null;
      }
    }

    this.prevGesture = gesture;
    this.draw();
  }

  snapSelected() {
    if (!this.selected) return;
    const p = this.selected;
    
    // Nearest grid
    const gx = Math.max(0, Math.min(this.grid - 1, Math.round(p.ox / this.tw)));
    const gy = Math.max(0, Math.min(this.grid - 1, Math.round(p.oy / this.th)));
    
    // Check if occupied by another piece (if not swapped)
    const occupant = this.pieces.find(op => op.cx === gx && op.cy === gy && op !== p);
    
    if (occupant && !occupant.locked) {
      // Auto-swap with the occupant
      occupant.cx = p.cx;
      occupant.cy = p.cy;
      occupant.ox = occupant.cx * this.tw;
      occupant.oy = occupant.cy * this.th;
      
      // Check if the swapped piece landed in its correct spot
      if (occupant.cx === occupant.tx && occupant.cy === occupant.ty) {
        occupant.locked = true;
      }
      
      p.cx = gx; 
      p.cy = gy;
      p.ox = gx * this.tw; 
      p.oy = gy * this.th;
    } else if (occupant && occupant.locked) {
      // Cannot swap with a locked piece, revert to old grid pos
      p.ox = p.cx * this.tw;
      p.oy = p.cy * this.th;
    } else {
      // Place in empty spot
      p.cx = gx; 
      p.cy = gy;
      p.ox = gx * this.tw; 
      p.oy = gy * this.th;
    }

    if (p.cx === p.tx && p.cy === p.ty) {
      p.locked = true;
      document.getElementById('snd-place')?.play().catch(()=>{});
    }

    this.updateProgress();
  }

  hideCursor() {
    this.cursor = null;
    if (this.selected) {
      this.snapSelected();
      this.selected = null;
    }
    this.draw();
  }

  updateProgress() {
    this.placedCount = this.pieces.filter(p => p.locked).length;
    if (this.placedCount === this.grid * this.grid && !this.solved) {
      this.solved = true;
      document.getElementById('snd-win')?.play().catch(()=>{});
      if (this.onSolved) this.onSolved();
    }
  }

  getProgress() {
    return this.placedCount / (this.grid * this.grid);
  }

  draw() {
    this.ctx.clearRect(0, 0, this.width, this.height);
    
    // Draw pieces
    for (const p of this.pieces) {
      const imgX = (p.tx * this.image.width) / this.grid;
      const imgY = (p.ty * this.image.height) / this.grid;
      const imgW = this.image.width / this.grid;
      const imgH = this.image.height / this.grid;
      
      this.ctx.drawImage(this.image, imgX, imgY, imgW, imgH, p.ox, p.oy, this.tw, this.th);
      
      // Grid lines
      this.ctx.strokeStyle = 'rgba(255,255,255,0.2)';
      this.ctx.lineWidth = 1;
      this.ctx.strokeRect(p.ox, p.oy, this.tw, this.th);
      
      // Highlight if locked
      if (p.locked) {
        this.ctx.fillStyle = 'rgba(57, 255, 20, 0.1)';
        this.ctx.fillRect(p.ox, p.oy, this.tw, this.th);
      }
      
      // Highlight if selected
      if (p === this.selected) {
        this.ctx.strokeStyle = this.color;
        this.ctx.lineWidth = 4;
        this.ctx.strokeRect(p.ox, p.oy, this.tw, this.th);
        this.ctx.fillStyle = `${this.color}33`;
        this.ctx.fillRect(p.ox, p.oy, this.tw, this.th);
      }
    }
    
    // Draw cursor
    if (this.cursor) {
      this.ctx.beginPath();
      this.ctx.arc(this.cursor.x, this.cursor.y, 10, 0, Math.PI * 2);
      this.ctx.fillStyle = this.prevGesture === 'pinch' ? '#fff' : this.color;
      this.ctx.fill();
      this.ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      this.ctx.lineWidth = 2;
      this.ctx.stroke();
    }
  }
}
