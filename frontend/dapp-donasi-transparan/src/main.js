import { ethers } from "ethers";
import { CONTRACT_ADDRESS, SEPOLIA_CHAIN_ID } from "../config.js";

// ABI minimum sesuai DonasiTransparan.sol.
const ABI = [
  // Public variables (automatic getter)
  "function admin() view returns (address)",
  "function totalDonasi() view returns (uint256)",
  "function totalDisalurkan() view returns (uint256)",
  "function donasiPerAlamat(address) view returns (uint256)",

  // Read functions
  "function cekDonasiSaya() view returns (uint256)",
  "function saldoTersedia() view returns (uint256)",
  "function totalDanaTersedia() view returns (uint256)",

  // Write functions
  "function donasi() payable",
  "function salurkanDana(address payable penerima, uint256 jumlah)",

  // Events
  "event DonasiMasuk(address indexed donatur, uint256 jumlah)",
  "event DanaDisalurkan(address indexed penerima, uint256 jumlah)"
];

// DOM helper
const $ = (id) => document.getElementById(id);

const inform = (msg) => {
  $("status").textContent = msg;
};

// Ethereum provider, signer, and contract
let provider;
let signer;
let contract;

// Menyimpan listener event agar tidak terpasang berulang kali.
let listenerDonasi;
let listenerPenyaluran;

// Validasi alamat kontrak
function periksaAlamat() {
  if (!ethers.isAddress(CONTRACT_ADDRESS)) {
    throw new Error(
      "Isi CONTRACT_ADDRESS yang valid pada config.js."
    );
  }
}

// Pemeriksaan jaringan Sepolia
async function periksaJaringan() {
  const jaringan = await provider.getNetwork();

  $("network").textContent =
    `${jaringan.name} (chainId ${jaringan.chainId})`;

  if (jaringan.chainId !== SEPOLIA_CHAIN_ID) {
    throw new Error(
      "MetaMask bukan pada Sepolia (chainId 11155111). " +
      "Pindahkan jaringan lalu hubungkan ulang."
    );
  }
}

// Format nilai Wei menjadi ETH
function formatETH(value) {
  return `${ethers.formatEther(value)} ETH`;
}

// Memendekkan alamat wallet untuk tampilan
function formatAlamat(address) {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

// Format timestamp Unix menjadi tanggal dan waktu lokal.
function formatWaktu(timestamp) {
  return new Date(Number(timestamp) * 1000).toLocaleString(
    "id-ID",
    {
      dateStyle: "medium",
      timeStyle: "medium"
    }
  );
}

// Mengambil pesan error
function pesanError(err) {
  if (err.code === "ACTION_REJECTED") {
    return "Transaksi dibatalkan oleh pengguna.";
  }

  return err.shortMessage || err.reason || err.message;
}

// Koneksi MetaMask
async function hubungkan() {
  try {
    if (!window.ethereum) {
      throw new Error(
        "MetaMask tidak ditemukan. Pasang ekstensi MetaMask."
      );
    }

    periksaAlamat();

    // Lepaskan listener dari kontrak sebelumnya.
    await lepasListenerEvent();

    provider = new ethers.BrowserProvider(window.ethereum);

    await provider.send("eth_requestAccounts", []);

    await periksaJaringan();

    signer = await provider.getSigner();

    contract = new ethers.Contract(
      CONTRACT_ADDRESS,
      ABI,
      signer
    );
        
    riwayatDonasi.length = 0;
    riwayatPenyaluran.length = 0;

    tampilkanRiwayat("riwayatDonasi", riwayatDonasi);
    tampilkanRiwayat("riwayatPenyaluran", riwayatPenyaluran);

    await pasangListenerEvent();

    const account = await signer.getAddress();

    $("account").textContent = formatAlamat(account);
    $("donorAddress").textContent = account;

    inform("Dompet berhasil terhubung. Memuat data kontrak...");

    await muatData();

  } catch (err) {
    inform(`Gagal menghubungkan: ${pesanError(err)}`);
  }
}

// Membaca seluruh data smart contract
async function muatData() {
  try {
    if (!contract || !provider) {
      throw new Error(
        "Hubungkan MetaMask terlebih dahulu."
      );
    }

    await periksaJaringan();

    const [
      admin,
      totalDonasi,
      totalDisalurkan,
      saldoTersedia,
      totalDanaTersedia,
      donasiSaya,
      account
    ] = await Promise.all([
      contract.admin(),
      contract.totalDonasi(),
      contract.totalDisalurkan(),
      contract.saldoTersedia(),
      contract.totalDanaTersedia(),
      contract.cekDonasiSaya(),
      signer.getAddress()
    ]);

    // Ringkasan donasi
    $("totalDonasi").textContent =
      formatETH(totalDonasi);

    $("totalDisalurkan").textContent =
      formatETH(totalDisalurkan);

    $("saldoTersedia").textContent =
      formatETH(saldoTersedia);

    $("totalDanaTersedia").textContent =
      formatETH(totalDanaTersedia);

    // Informasi donatur
    $("donorAddress").textContent = account;

    $("donasiSaya").textContent =
      formatETH(donasiSaya);

    // Pemeriksaan hak akses admin
    const isAdmin =
      admin.toLowerCase() === account.toLowerCase();

    $("role").textContent =
      isAdmin ? "Admin" : "Donatur";

    $("adminPanel").hidden = !isAdmin;

    inform("Data berhasil dibaca dari Sepolia.");

  } catch (err) {
    inform(`Gagal membaca data: ${pesanError(err)}`);
  }
}

// Menyimpan aktivitas yang diterima selama sesi frontend.
const riwayatDonasi = [];
const riwayatPenyaluran = [];

// Menyimpan identitas event yang sudah diproses.
const eventTerproses = new Set();

// Memproses event blockchain dan menambahkan aktivitas ke tabel.
async function prosesEventRiwayat(
  elementId,
  alamat,
  jumlah,
  event,
  riwayat
) {
  try {
    const log = event.log;

    const eventId =
      `${log.transactionHash}-${log.index}`;

    // Periksa dan tandai event secara sinkron.
    if (eventTerproses.has(eventId)) {
      return;
    }

    eventTerproses.add(eventId);

    const blok = await provider.getBlock(log.blockNumber);

    if (!blok) {
      throw new Error("Blok transaksi tidak ditemukan.");
    }

    riwayat.push({
      alamat,
      jumlah,
      waktu: blok.timestamp,
      hash: log.transactionHash,
      blockNumber: log.blockNumber,
      index: log.index
    });

    tampilkanRiwayat(elementId, riwayat);

  } catch (err) {
    inform(`Gagal memproses event: ${pesanError(err)}`);
  }
}

// Menampilkan data riwayat ke tabel HTML.
function tampilkanRiwayat(elementId, data) {
  const tbody = $(elementId);

  tbody.replaceChildren();

  if (data.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");

    cell.colSpan = 4;
    cell.textContent = "Belum ada aktivitas.";
    cell.className = "note";

    row.appendChild(cell);
    tbody.appendChild(row);

    return;
  }

  // Aktivitas terbaru ditampilkan terlebih dahulu.
  data.sort((a, b) =>
    b.blockNumber - a.blockNumber ||
    b.index - a.index
  );

  for (const item of data) {
    const row = document.createElement("tr");

    const alamat = document.createElement("td");
    alamat.textContent = formatAlamat(item.alamat);

    const jumlah = document.createElement("td");
    jumlah.textContent = formatETH(item.jumlah);

    const waktu = document.createElement("td");
    waktu.textContent = formatWaktu(item.waktu);

    const transaksi = document.createElement("td");
    const link = document.createElement("a");

    link.href =
      `https://sepolia.etherscan.io/tx/${item.hash}`;

    link.textContent = formatAlamat(item.hash);
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    transaksi.appendChild(link);

    row.append(
      alamat,
      jumlah,
      waktu,
      transaksi
    );

    tbody.appendChild(row);
  }
}

// Memasang listener untuk aktivitas blockchain terbaru.
async function pasangListenerEvent() {
  if (!contract) {
    return;
  }

  await lepasListenerEvent();

  listenerDonasi = (donatur, jumlah, event) => {
    prosesEventRiwayat(
      "riwayatDonasi",
      donatur,
      jumlah,
      event,
      riwayatDonasi
    );

    muatData();
  };

  listenerPenyaluran = (penerima, jumlah, event) => {
    console.log("Event DanaDisalurkan diterima:", {
      penerima,
      jumlah: formatETH(jumlah),
      event
    });

    prosesEventRiwayat(
      "riwayatPenyaluran",
      penerima,
      jumlah,
      event,
      riwayatPenyaluran
    );

    muatData();
  };

  await contract.on("DonasiMasuk", listenerDonasi);
  await contract.on("DanaDisalurkan", listenerPenyaluran);

  console.log("Event listeners berhasil dipasang.");
}

// Melepaskan listener dari kontrak sebelumnya.
async function lepasListenerEvent() {
  if (!contract) {
    return;
  }

  if (listenerDonasi) {
    await contract.off(
      "DonasiMasuk",
      listenerDonasi
    );

    listenerDonasi = null;
  }

  if (listenerPenyaluran) {
    await contract.off(
      "DanaDisalurkan",
      listenerPenyaluran
    );

    listenerPenyaluran = null;
  }
}

// Proses donasi
async function berikanDonasi(event) {
  event.preventDefault();

  const btn = $("donateBtn");

  try {
    if (!contract) {
      throw new Error(
        "Hubungkan MetaMask terlebih dahulu."
      );
    }

    const teks = $("jumlahDonasi").value.trim();

    if (!teks) {
      throw new Error("Masukkan nominal donasi.");
    }

    // Konversi ETH menjadi Wei
    const jumlah = ethers.parseEther(teks);

    const minimumDonasi = ethers.parseEther("0.001");

    if (jumlah < minimumDonasi) {
      throw new Error(
        "Donasi minimal 0,001 ETH."
      );
    }

    await periksaJaringan();

    btn.disabled = true;

    inform("Silakan konfirmasi transaksi melalui MetaMask...");

    // Mengirim ETH melalui fungsi payable donasi()
    const tx = await contract.donasi({
      value: jumlah
    });

    inform(
      `Donasi dikirim: ${tx.hash}. Menunggu konfirmasi blok...`
    );

    const receipt = await tx.wait();

    if (receipt.status !== 1) {
      throw new Error("Transaksi donasi tidak berhasil.");
    }

    $("formDonasi").reset();

    await muatData();

    inform(
      `Donasi berhasil! Hash transaksi: ${tx.hash}`
    );

  } catch (err) {
    inform(`Donasi gagal: ${pesanError(err)}`);

  } finally {
    btn.disabled = false;
  }
}

// Proses penyaluran dana oleh admin
async function salurkanDana(event) {
  event.preventDefault();

  const btn = $("withdrawBtn");

  try {
    if (!contract) {
      throw new Error(
        "Hubungkan MetaMask terlebih dahulu."
      );
    }

    const alamat = $("penerima").value.trim();
    const teks = $("jumlahPenyaluran").value.trim();

    if (!ethers.isAddress(alamat)) {
      throw new Error(
        "Alamat wallet penerima tidak valid."
      );
    }

    if (alamat === ethers.ZeroAddress) {
      throw new Error(
        "Alamat penerima tidak boleh berupa zero address."
      );
    }

    if (!teks) {
      throw new Error("Masukkan nominal penyaluran.");
    }

    const jumlah = ethers.parseEther(teks);

    if (jumlah <= 0n) {
      throw new Error(
        "Nominal penyaluran harus lebih dari nol."
      );
    }

    await periksaJaringan();

    // Pemeriksaan admin sebelum transaksi
    const [admin, account] = await Promise.all([
      contract.admin(),
      signer.getAddress()
    ]);

    if (admin.toLowerCase() !== account.toLowerCase()) {
      throw new Error(
        "Wallet yang terhubung bukan admin kontrak."
      );
    }

    btn.disabled = true;

    inform(
      "Silakan konfirmasi penyaluran dana melalui MetaMask..."
    );

    const tx = await contract.salurkanDana(
      alamat,
      jumlah
    );

    inform(
      `Penyaluran dikirim: ${tx.hash}. Menunggu konfirmasi blok...`
    );

    const receipt = await tx.wait();

    if (receipt.status !== 1) {
      throw new Error(
        "Transaksi penyaluran tidak berhasil."
      );
    }

    $("formPenyaluran").reset();

    await muatData();

    inform(
      `Penyaluran dana berhasil! Hash transaksi: ${tx.hash}`
    );

  } catch (err) {
    inform(`Penyaluran gagal: ${pesanError(err)}`);

  } finally {
    btn.disabled = false;
  }
}

// Event listener
$("connectBtn").addEventListener("click", hubungkan);

$("refreshBtn").addEventListener("click",
  async () => {
    inform("Memuat ulang data kontrak...");
    await muatData();
  }
);

$("formDonasi").addEventListener(
  "submit",
  berikanDonasi
);

$("formPenyaluran").addEventListener(
  "submit",
  salurkanDana
);

// Pemantauan perubahan akun MetaMask
if (window.ethereum?.on) {
  window.ethereum.on("accountsChanged", async () => {
    await lepasListenerEvent();

    // Bersihkan riwayat sesi sebelumnya.
    riwayatDonasi.length = 0;
    riwayatPenyaluran.length = 0;

    tampilkanRiwayat("riwayatDonasi", riwayatDonasi);
    tampilkanRiwayat("riwayatPenyaluran", riwayatPenyaluran);

    contract = null;
    signer = null;
    provider = null;

    $("account").textContent =
      "Akun berubah — hubungkan ulang";

    $("donorAddress").textContent = "-";
    $("role").textContent = "-";
    $("adminPanel").hidden = true;

    inform(
      "Akun MetaMask berubah. Hubungkan kembali wallet."
    );
  });

  // Pemantauan perubahan jaringan
  window.ethereum.on("chainChanged", async () => {
    await lepasListenerEvent();

    // Bersihkan riwayat sesi sebelumnya.
    riwayatDonasi.length = 0;
    riwayatPenyaluran.length = 0;

    tampilkanRiwayat("riwayatDonasi", riwayatDonasi);
    tampilkanRiwayat("riwayatPenyaluran", riwayatPenyaluran);

    contract = null;
    signer = null;
    provider = null;

    $("network").textContent =
      "Jaringan berubah — hubungkan ulang";

    $("account").textContent = "Belum terhubung";
    $("role").textContent = "-";
    $("adminPanel").hidden = true;

    inform(
      "Jaringan berubah. Hubungkan kembali MetaMask."
    );
  });
}
