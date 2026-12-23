// SPDX-License-Identifier: MIT
pragma solidity >=0.8.2 <0.9.0;

contract DonasiTransparan {
    address public admin;
    uint256 public totalDonasi;
    uint256 public totalDisalurkan;

    mapping(address => uint256) public donasiPerAlamat;

    bool private sedangMenyalurkan;

    event DonasiMasuk(address indexed donatur, uint256 jumlah);
    event DanaDisalurkan(address indexed penerima, uint256 jumlah);

    constructor() {
        admin = msg.sender;
    }

    modifier hanyaAdmin() {
        require(msg.sender == admin, "Bukan admin");
        _;
    }

    modifier nonReentrant() {
        require(!sedangMenyalurkan, "Penyaluran sedang berlangsung");
        sedangMenyalurkan = true;
        _;
        sedangMenyalurkan = false;
    }

    function donasi() external payable {
        require(msg.value >= 0.001 ether, "Donasi minimal 0.001 ETH");
        totalDonasi += msg.value;
        donasiPerAlamat[msg.sender] += msg.value;

        emit DonasiMasuk(msg.sender, msg.value);
    }

    function cekDonasiSaya() external view returns (uint256) {
        return donasiPerAlamat[msg.sender];
    }

    function saldoTersedia() external view returns (uint256) {
        return address(this).balance;
    }
    
    function totalDanaTersedia() external view returns (uint256) {
        return totalDonasi - totalDisalurkan;
    }

    function salurkanDana(address payable penerima, uint256 jumlah)
        external hanyaAdmin nonReentrant
    {
        require(penerima != address(0), "Alamat penerima tidak valid");
        require(jumlah > 0, "Jumlah harus lebih dari nol");
        require(jumlah <= address(this).balance, "Saldo tidak mencukupi");

        totalDisalurkan += jumlah;

        (bool berhasil, ) = penerima.call{value: jumlah}("");
        require(berhasil, "Penyaluran dana gagal");

        emit DanaDisalurkan(penerima, jumlah);
    }
}